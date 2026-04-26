/**
 * Core email-intake worker.
 *
 * Polls email accounts, extracts PDF attachments that look like invoices,
 * uploads them to Supabase Storage, and writes email_ingestions /
 * email_attachments rows. Marks processed emails as read to avoid
 * re-processing.
 */

import {
  type SupabaseClientManager,
  InboxAuthError,
  InboxSyncError,
  isInboxAuthError,
  isInboxSyncError,
  generateDeterministicId,
  EmailBlocklistRepository,
  EmailIngestionRepository,
  EmailAccountRepository,
  EmailIngestionStatus,
  EmailAttachmentStatus,
  convertDocxToPdfViaOcr,
  DocxConversionHttpError,
  replaceDocxExtensionWithPdf,
} from "@invoiceprocessor/shared";

function createLoggerWithContext(ctx: string) {
  return {
    info: (msg: string, meta?: Record<string, unknown>) => console.log(`[${ctx}] ${msg}`, meta ?? ""),
    error: (msg: string, meta?: Record<string, unknown>) => console.error(`[${ctx}] ${msg}`, meta ?? ""),
    warn: (msg: string, meta?: Record<string, unknown>) => console.warn(`[${ctx}] ${msg}`, meta ?? ""),
  };
}
import { config } from "./core/config.js";
import { shouldIngest } from "./core/email-discovery.js";
import { classifyInvoice } from "./adapters/invoice-classifier.js";
import {
  type AccountCredentials,
  createEmailClient,
} from "./core/email-provider-strategy.js";
import type { EmailAttachment, EmailMessage } from "./ports/email-client.js";

const logger = createLoggerWithContext("email-intake");

/** Batch size for processing attachments concurrently. */
const ATTACHMENT_BATCH_SIZE = 5;

export interface EmailAccount {
  id: string;
  teamId: string;
  locationId: string;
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
 * download PDF attachments, upload to Supabase Storage, record ingestion
 * rows, mark as read.
 */
export async function processAccount(
  account: EmailAccount,
  db: SupabaseClientManager,
): Promise<WorkerStats> {
  const stats: WorkerStats = {
    accountsProcessed: 1,
    emailsScanned: 0,
    invoicesFound: 0,
    attachmentsUploaded: 0,
    errors: 0,
  };

  const accountRepo = new EmailAccountRepository(db);
  const blocklistRepo = new EmailBlocklistRepository(db);
  const ingestionRepo = new EmailIngestionRepository(db);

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
    // Structured error classification
    if (isInboxAuthError(err)) {
      logger.error(`Auth error for account ${account.id}: ${err.code}`, {
        provider: err.provider,
        requiresReauth: err.requiresReauth,
      });
      if (err.requiresReauth) {
        await accountRepo.recordFailure(account.id, err.message);
      }
      stats.errors++;
      return stats;
    }

    if (isInboxSyncError(err)) {
      logger.warn(`Sync error for account ${account.id}: ${err.code}`, {
        provider: err.provider,
        retryable: err.isRetryable(),
      });
      if (err.isRetryable()) {
        await accountRepo.recordPollWarning(account.id, err.message);
      }
      stats.errors++;
      return stats;
    }

    // Classify raw HTTP-like errors into structured types
    const httpStatus = extractHttpStatus(err);
    if (httpStatus === 401 || httpStatus === 403) {
      const authErr = new InboxAuthError({
        code: httpStatus === 401 ? "unauthorized" : "forbidden",
        provider: account.credentials.provider,
        message: err instanceof Error ? err.message : String(err),
        requiresReauth: true,
        cause: err instanceof Error ? err : undefined,
      });
      logger.error(`Auth error for account ${account.id}: ${authErr.code}`, {
        provider: authErr.provider,
      });
      await accountRepo.recordFailure(account.id, authErr.message);
      stats.errors++;
      return stats;
    }

    if (httpStatus === 429) {
      const syncErr = new InboxSyncError({
        code: "rate_limited",
        provider: account.credentials.provider,
        message: err instanceof Error ? err.message : String(err),
        cause: err instanceof Error ? err : undefined,
      });
      logger.warn(`Rate limited for account ${account.id}`, {
        provider: syncErr.provider,
      });
      await accountRepo.recordPollWarning(account.id, syncErr.message);
      stats.errors++;
      return stats;
    }

    logger.error(`Failed to fetch emails for account ${account.id}`, {
      error: err instanceof Error ? err.message : String(err),
    });
    stats.errors++;
    return stats;
  }

  stats.emailsScanned = emails.length;
  logger.info(`Fetched ${emails.length} emails for account ${account.id}`);

  for (const email of emails) {
    // Blocklist check
    const blocked = await blocklistRepo.isBlocked(account.teamId, email.from);
    if (blocked) {
      logger.info(`Skipping blocked sender: ${email.from}`);
      continue;
    }

    logger.info(`Processing email: "${email.subject}"`);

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

    // Keyword gate: ingest if the subject or any attachment filename
    // contains an invoice-related keyword. Runs AFTER attachment fetch
    // because the filename match is the stronger signal for vendor emails
    // with terse / generic subjects ("March 2026", "Your statement").
    const attachmentNames = attachments.map((a) => a.filename ?? "");
    const gate = shouldIngest(email.subject, attachmentNames);
    if (!gate.match) {
      logger.info(
        `Skipping email ${email.id} — no invoice keyword in subject or attachment names`,
        { subject: email.subject, attachment_names: attachmentNames },
      );
      continue;
    }
    stats.invoicesFound++;
    logger.info(`Matched invoice keywords: ${gate.matched.join(", ")}`);

    // Check if already ingested (dedup by message_id)
    const existingIngestion = await ingestionRepo.getIngestionByMessageId(
      account.teamId,
      account.locationId,
      email.id,
    );
    let ingestionId: string;

    if (existingIngestion) {
      // Check if attachments were actually uploaded (stored_path not null)
      const existingId = existingIngestion.id as string;
      const { data: atts } = await db.client
        .from("email_attachments")
        .select("id, stored_path")
        .eq("email_ingestion_id", existingId);

      const hasUploaded = (atts ?? []).some((a: Record<string, unknown>) => a.stored_path);

      if (hasUploaded) {
        logger.info(`Skipping already-ingested email ${email.id}, marking as read`);
        try { await client.markAsRead(email.id); } catch { /* best-effort */ }
        continue;
      }

      // Attachments missing — delete the broken record and re-process
      logger.info(`Re-processing email ${email.id} (attachments missing)`);
      await db.client.from("email_attachments").delete().eq("email_ingestion_id", existingId);
      await db.client.from("email_ingestions").delete().eq("id", existingId);
    }

    ingestionId = crypto.randomUUID();
    try {
      await ingestionRepo.createIngestion(
        ingestionId,
        account.teamId,
        account.locationId,
        email.id,
        email.from,
        email.subject,
        attachments.length,
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : (err && typeof err === "object" ? JSON.stringify(err) : String(err));
      // Skip duplicate key errors silently
      if (typeof detail === "string" && detail.includes("23505")) {
        logger.info(`Skipping duplicate email ${email.id}`);
        continue;
      }
      logger.error(`Failed to create ingestion record for email ${email.id}`, {
        error: detail,
      });
      stats.errors++;
      continue;
    }

    // Process attachments in batches of ATTACHMENT_BATCH_SIZE
    for (let i = 0; i < attachments.length; i += ATTACHMENT_BATCH_SIZE) {
      const batch = attachments.slice(i, i + ATTACHMENT_BATCH_SIZE);

      const results = await Promise.allSettled(
        batch.map(async (att) => {
          // Dedup check
          const dedupId = generateDeterministicId(email.id + "_" + att.filename);
          const exists = await ingestionRepo.messageIdExists(
            account.teamId,
            account.locationId,
            dedupId,
          );
          if (exists) {
            logger.info(`Skipping duplicate attachment: ${att.filename}`);
            return { skipped: true, filename: att.filename };
          }

          // Create attachment record as pending
          const attachmentId = crypto.randomUUID();
          await ingestionRepo.createAttachment(
            attachmentId,
            ingestionId,
            att.filename,
            null,
            null,
            EmailAttachmentStatus.pending,
          );

          // If this is a .docx attachment, convert it to PDF via the OCR
          // service BEFORE storage upload so every downstream consumer
          // (PDF viewer, OCR pipeline, exports) sees a canonical PDF.
          // Keeping the original .docx around would break the dashboard
          // viewer (FPDF_LoadMemDocument fails on docx).
          const DOCX_MIME =
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
          let uploadBytes: Uint8Array | Buffer = att.data;
          let uploadFilename = att.filename;
          let uploadMime = att.mimeType;
          if (
            att.mimeType === DOCX_MIME ||
            att.filename.toLowerCase().endsWith(".docx")
          ) {
            try {
              const ocrUrl = process.env.OCR_SERVICE_URL || "http://localhost:8081";
              uploadBytes = await convertDocxToPdfViaOcr(att.data, att.filename, {
                ocrServiceUrl: ocrUrl,
              });
              uploadFilename = replaceDocxExtensionWithPdf(att.filename);
              uploadMime = "application/pdf";
              logger.info(
                `Converted .docx → PDF via OCR service: ${att.filename} → ${uploadFilename}`,
              );
            } catch (err) {
              const detail =
                err instanceof DocxConversionHttpError
                  ? `${err.status}: ${err.detail}`
                  : err instanceof Error
                    ? err.message
                    : String(err);
              logger.error(
                `docx→pdf conversion failed for ${att.filename}, uploading original`,
                { error: detail },
              );
              // Fall through: upload the raw .docx. The OCR service's
              // parse-and-extract path still handles .docx internally,
              // so extraction works — only the PDF viewer preview will
              // be unavailable for this invoice.
            }
          }

          // Upload to Supabase Storage with the (possibly converted) bytes
          // and real mime. contentType drives the HTTP Content-Type Supabase
          // serves on download, so the PDF viewer sees application/pdf.
          const storagePath = `${account.teamId}/inbox/${ingestionId}/${uploadFilename}`;
          const { error: uploadError } = await db.client.storage
            .from(config.invoiceBucket)
            .upload(storagePath, uploadBytes, {
              contentType: uploadMime,
              upsert: true,
            });

          if (uploadError) {
            throw new Error(`Storage upload failed: ${uploadError.message}`);
          }

          // Persist stored_path immediately so the attachment is visible
          // in the Inbox even if classification fails below.
          await ingestionRepo.updateAttachmentStatus(
            attachmentId,
            EmailAttachmentStatus.pending,
            null,
            storagePath,
          );

          // Classify the stored file (PDF after any .docx conversion).
          // Pass the POST-conversion bytes so the Gemini fallback path
          // doesn't accidentally see raw .docx bytes.
          const classification = await classifyInvoice(
            Buffer.from(uploadBytes),
            uploadFilename,
            storagePath,
          );

          if (classification.error) {
            logger.warn(
              `Classification deferred for ${uploadFilename}: ${classification.error}`,
            );
          } else {
            logger.info(
              `Classified ${uploadFilename}: isInvoice=${classification.isInvoice}, vendor=${classification.vendorName}, amount=${classification.totalAmount}`,
            );
          }

          // Pending on classifier error (OCR unreachable etc.) so the UI can
          // render "Extraction deferred — retry" instead of showing the
          // null vendor/amount as if it were the real extraction result.
          // Queued only when classification actually completed. Error
          // message is stashed on email_attachments.error_message so the
          // UI can surface a meaningful reason.
          const attachmentStatus = classification.error
            ? EmailAttachmentStatus.pending
            : EmailAttachmentStatus.queued;
          await ingestionRepo.updateAttachmentStatus(
            attachmentId,
            attachmentStatus,
            null,
            null,
            classification.error,
          );

          // Update the ingestion record with extracted data
          const ingestionUpdate: Record<string, unknown> = {
            file_path: [storagePath],
            content_type: uploadMime,
          };
          if (classification.vendorName) {
            ingestionUpdate.display_name = classification.vendorName;
          }
          if (classification.totalAmount != null) {
            ingestionUpdate.amount = classification.totalAmount;
          }
          if (classification.currency) {
            ingestionUpdate.currency = classification.currency;
          }
          if (!classification.isInvoice) {
            ingestionUpdate.status = "other";
          }

          await db.client
            .from("email_ingestions")
            .update(ingestionUpdate)
            .eq("id", ingestionId);

          // Also store classification data on the attachment itself
          await db.client
            .from("email_attachments")
            .update({
              vendor_name: classification.vendorName,
              amount: classification.totalAmount,
              currency: classification.currency,
              invoice_date: classification.invoiceDate,
              invoice_number: classification.invoiceNumber,
              is_invoice: classification.isInvoice,
            })
            .eq("id", attachmentId);

          logger.info(`Uploaded & classified ${att.filename} -> ${storagePath}`);
          return { skipped: false, filename: att.filename };
        }),
      );

      for (const result of results) {
        if (result.status === "fulfilled") {
          if (!result.value.skipped) {
            stats.attachmentsUploaded++;
          }
        } else {
          logger.error(`Failed to process attachment`, {
            error: result.reason instanceof Error
              ? result.reason.message
              : String(result.reason),
          });
          stats.errors++;
        }
      }
    }

    // Update ingestion status to completed
    try {
      await ingestionRepo.updateStatus(ingestionId, EmailIngestionStatus.completed);
    } catch (err) {
      logger.warn(`Failed to update ingestion status for ${ingestionId}`, {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    try {
      await client.markAsRead(email.id);
      await ingestionRepo.recordMarkReadSuccess(ingestionId);
    } catch (err) {
      logger.error(`Failed to mark email ${email.id} as read`, {
        error: err instanceof Error ? err.message : String(err),
      });
      await ingestionRepo.recordMarkReadFailure(
        ingestionId,
        err instanceof Error ? err.message : String(err),
      ).catch(() => {});
      stats.errors++;
    }
  }

  // Update account's lastPolled timestamp on success
  try {
    await accountRepo.updateLastPolled(account.id);
  } catch (err) {
    logger.warn(`Failed to update lastPolled for account ${account.id}`, {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return stats;
}

/**
 * Process all accounts concurrently and aggregate statistics.
 */
export async function processAllAccounts(
  accounts: EmailAccount[],
  db: SupabaseClientManager,
): Promise<WorkerStats> {
  const results = await Promise.allSettled(
    accounts.map((account) => processAccount(account, db)),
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
      const reason = result.reason;
      let errorDetail: string;
      if (reason instanceof Error) {
        errorDetail = reason.message;
      } else if (reason && typeof reason === "object") {
        errorDetail = JSON.stringify(reason);
      } else {
        errorDetail = String(reason);
      }
      logger.error(`Unhandled error processing account ${account.id}`, {
        error: errorDetail,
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

/**
 * Attempt to extract an HTTP status code from an error object.
 * Handles common shapes: { status }, { statusCode }, { response: { status } }.
 */
function extractHttpStatus(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const obj = err as Record<string, unknown>;
  if (typeof obj.status === "number") return obj.status;
  if (typeof obj.statusCode === "number") return obj.statusCode;
  if (
    typeof obj.response === "object" &&
    obj.response !== null &&
    typeof (obj.response as Record<string, unknown>).status === "number"
  ) {
    return (obj.response as Record<string, unknown>).status as number;
  }
  return undefined;
}
