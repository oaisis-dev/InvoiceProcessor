/**
 * Core email-intake worker.
 *
 * Polls email accounts, extracts PDF attachments that look like invoices,
 * uploads them to GCS, and publishes Pub/Sub messages for downstream
 * processing. Marks processed emails as read to avoid re-processing.
 */

function createLoggerWithContext(ctx: string) {
  return {
    info: (msg: string, meta?: Record<string, unknown>) => console.log(`[${ctx}] ${msg}`, meta ?? ""),
    error: (msg: string, meta?: Record<string, unknown>) => console.error(`[${ctx}] ${msg}`, meta ?? ""),
    warn: (msg: string, meta?: Record<string, unknown>) => console.warn(`[${ctx}] ${msg}`, meta ?? ""),
  };
}
import { uploadToGcs } from "./adapters/gcs-storage.js";
import {
  type InvoiceMessage,
  publishInvoiceMessage,
} from "./adapters/pubsub-publisher.js";
import { config } from "./config.js";
import { isLikelyInvoiceEmail } from "./email-discovery.js";
import {
  type AccountCredentials,
  createEmailClient,
} from "./email-provider-strategy.js";
import type { EmailAttachment, EmailMessage } from "./ports/email-client.js";

const logger = createLoggerWithContext("email-intake");

export interface EmailAccount {
  id: string;
  teamId: string;
  credentials: AccountCredentials;
  lastAccessed?: string;
}

export interface WorkerStats {
  accountsProcessed: number;
  emailsScanned: number;
  invoicesFound: number;
  attachmentsUploaded: number;
  errors: number;
}

/**
 * Process a single email account: fetch unread emails, filter for invoices,
 * download PDF attachments, upload to GCS, publish events, mark as read.
 */
export async function processAccount(
  account: EmailAccount,
): Promise<WorkerStats> {
  const stats: WorkerStats = {
    accountsProcessed: 1,
    emailsScanned: 0,
    invoicesFound: 0,
    attachmentsUploaded: 0,
    errors: 0,
  };

  const client = createEmailClient(account.credentials);

  const since = account.lastAccessed
    ? new Date(account.lastAccessed)
    : (() => {
        const d = new Date();
        d.setDate(d.getDate() - 30);
        return d;
      })();

  let emails: EmailMessage[];
  try {
    emails = await client.fetchEmails({
      since,
      maxResults: config.maxEmailsPerPoll,
    });
  } catch (err) {
    logger.error(`Failed to fetch emails for account ${account.id}`, {
      error: err instanceof Error ? err.message : String(err),
    });
    stats.errors++;
    return stats;
  }

  stats.emailsScanned = emails.length;
  logger.info(`Fetched ${emails.length} emails for account ${account.id}`);

  for (const email of emails) {
    if (!isLikelyInvoiceEmail(email.subject)) {
      continue;
    }

    stats.invoicesFound++;
    logger.info(`Invoice email detected: "${email.subject}"`);

    let attachments: EmailAttachment[];
    try {
      attachments = await client.getAttachments(email.id);
    } catch (err) {
      logger.error(`Failed to get attachments for email ${email.id}`, {
        error: err instanceof Error ? err.message : String(err),
      });
      stats.errors++;
      continue;
    }

    if (attachments.length === 0) {
      continue;
    }

    for (const att of attachments) {
      try {
        const gcsUri = await uploadToGcs(
          account.teamId,
          att.filename,
          att.data,
        );

        const msg: InvoiceMessage = {
          teamId: account.teamId,
          gcsUri,
          filename: att.filename,
          senderEmail: email.from,
          senderDomain: extractRootDomain(email.from),
          subject: email.subject,
        };

        await publishInvoiceMessage(msg);
        stats.attachmentsUploaded++;

        logger.info(`Uploaded ${att.filename} -> ${gcsUri}`);
      } catch (err) {
        logger.error(`Failed to process attachment ${att.filename}`, {
          error: err instanceof Error ? err.message : String(err),
        });
        stats.errors++;
      }
    }

    try {
      await client.markAsRead(email.id);
    } catch (err) {
      logger.error(`Failed to mark email ${email.id} as read`, {
        error: err instanceof Error ? err.message : String(err),
      });
      stats.errors++;
    }
  }

  return stats;
}

/**
 * Process all accounts concurrently and aggregate statistics.
 */
export async function processAllAccounts(
  accounts: EmailAccount[],
): Promise<WorkerStats> {
  const results = await Promise.allSettled(
    accounts.map((account) => processAccount(account)),
  );

  const totals: WorkerStats = {
    accountsProcessed: 0,
    emailsScanned: 0,
    invoicesFound: 0,
    attachmentsUploaded: 0,
    errors: 0,
  };

  for (let i = 0; i < results.length; i++) {
    const result = results[i]!;
    if (result.status === "fulfilled") {
      const s = result.value;
      totals.accountsProcessed += s.accountsProcessed;
      totals.emailsScanned += s.emailsScanned;
      totals.invoicesFound += s.invoicesFound;
      totals.attachmentsUploaded += s.attachmentsUploaded;
      totals.errors += s.errors;
    } else {
      const account = accounts[i]!;
      logger.error(`Unhandled error processing account ${account.id}`, {
        error: result.reason instanceof Error
          ? result.reason.message
          : String(result.reason),
      });
      totals.errors++;
      totals.accountsProcessed++;
    }
  }

  return totals;
}

// ── helpers ────────────────────────────────────────────────────────────

function extractRootDomain(email: string): string | undefined {
  const match = email.match(/<([^>]+)>/) ?? [null, email];
  const addr = match[1] ?? email;
  const domain = addr.split("@")[1];
  if (!domain) return undefined;

  const parts = domain.split(".");
  const len = parts.length;
  return len >= 2 ? `${parts[len - 2]}.${parts[len - 1]}` : domain;
}
