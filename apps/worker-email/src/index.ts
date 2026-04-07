/**
 * Entry point for the email-intake cron worker.
 *
 * Loads email accounts from the database, processes each through the
 * appropriate provider adapter, and logs aggregate stats.
 *
 * Designed to be invoked on a schedule (e.g. every minute via cron or
 * a Kubernetes CronJob). Exits after a single pass.
 */

import { createDecipheriv } from "node:crypto";
import {
  createLogger,
  SupabaseClientManager,
  EmailAccountRepository,
} from "@invoiceprocessor/shared";
import { config } from "./core/config.js";
import {
  type EmailAccount,
  processAllAccounts,
} from "./email-intake-worker.js";
import type { AccountCredentials, ProviderType } from "./core/email-provider-strategy.js";

const logger = createLogger({ service: "worker-email" });

const db = new SupabaseClientManager(
  config.supabaseUrl,
  config.supabaseSecretKey,
);

function decryptToken(encryptedB64: string, keyHex: string): string {
  const key = Buffer.from(keyHex, "hex");
  const raw = Buffer.from(encryptedB64, "base64");
  const nonce = raw.subarray(0, 12);
  const authTag = raw.subarray(raw.length - 16);
  const ciphertext = raw.subarray(12, raw.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

const PROVIDER_MAP: Record<string, ProviderType> = {
  google: "gmail",
  microsoft: "outlook",
  gmail: "gmail",
  outlook: "outlook",
  imap: "imap",
};

/**
 * Load active email accounts from Supabase and map to EmailAccount shape.
 */
async function loadAccounts(): Promise<EmailAccount[]> {
  const accountRepo = new EmailAccountRepository(db);
  const rows = await accountRepo.getActiveAccounts();
  const key = config.emailTokenEncryptionKey;

  return rows.map((row) => {
    const dbProvider = (row.provider as string) ?? "";
    const provider = PROVIDER_MAP[dbProvider] ?? "gmail";
    const accessTokenEnc = row.access_token_encrypted as string | undefined;
    const refreshTokenEnc = row.refresh_token_encrypted as string | undefined;

    const credentials: AccountCredentials = {
      provider,
      accessToken: accessTokenEnc ? decryptToken(accessTokenEnc, key) : undefined,
      refreshToken: refreshTokenEnc ? decryptToken(refreshTokenEnc, key) : undefined,
      expiryDate: (row.token_expires_at as string) ?? undefined,
    };

    return {
      id: row.id as string,
      teamId: row.org_id as string,
      locationId: (row.location_id as string) ?? (row.org_id as string),
      credentials,
      lastAccessed: (row.last_polled_at as string) ?? undefined,
    };
  });
}

async function main(): Promise<void> {
  const runId = crypto.randomUUID().slice(0, 8);

  logger.info("run.started", {
    run_id: runId,
    poll_interval_ms: config.pollIntervalMs,
  });

  const accounts = await loadAccounts();

  if (accounts.length === 0) {
    logger.info("run.no_accounts", { run_id: runId });
    return;
  }

  logger.info("run.processing", {
    run_id: runId,
    account_count: accounts.length,
  });

  const start = performance.now();
  const stats = await processAllAccounts(accounts, db);
  const durationMs = Math.round(performance.now() - start);

  logger.info("run.completed", {
    run_id: runId,
    duration_ms: durationMs,
    accounts_processed: stats.accountsProcessed,
    emails_scanned: stats.emailsScanned,
    invoices_found: stats.invoicesFound,
    attachments_uploaded: stats.attachmentsUploaded,
    errors: stats.errors,
    outcome: stats.errors > 0 ? "partial_failure" : "success",
  });

  if (stats.errors > 0) {
    logger.warn("run.completed_with_errors", {
      run_id: runId,
      error_count: stats.errors,
    });
  }
}

const once = process.argv.includes("--once");

if (once) {
  await main();
} else {
  logger.info("run.loop_mode", { poll_interval_ms: config.pollIntervalMs });
  while (true) {
    try {
      await main();
    } catch (err) {
      logger.error("run.crash", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
    await new Promise((resolve) => setTimeout(resolve, config.pollIntervalMs));
  }
}
