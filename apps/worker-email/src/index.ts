/**
 * Entry point for the email-intake cron worker.
 *
 * Loads email accounts from the database, processes each through the
 * appropriate provider adapter, and logs aggregate stats.
 *
 * Designed to be invoked on a schedule (e.g. every minute via cron or
 * a Kubernetes CronJob). Exits after a single pass.
 */

import { createLogger } from "@invoiceprocessor/shared";
import { config } from "./config.js";
import {
  type EmailAccount,
  processAllAccounts,
} from "./email-intake-worker.js";

const logger = createLogger({ service: "worker-email" });

/**
 * Load active email accounts.
 *
 * TODO: Replace this stub with a real database query once the DB schema
 * and query module for worker-email accounts are wired up. For now we
 * return an empty list so the worker starts cleanly.
 */
async function loadAccounts(): Promise<EmailAccount[]> {
  // Placeholder — will be replaced with a DB call, e.g.:
  // return getActiveEmailAccounts(db);
  return [];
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
  const stats = await processAllAccounts(accounts);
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

await main();
