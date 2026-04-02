/**
 * Entry point for the email-intake cron worker.
 *
 * Loads email accounts from the database, processes each through the
 * appropriate provider adapter, and logs aggregate stats.
 *
 * Designed to be invoked on a schedule (e.g. every minute via cron or
 * a Kubernetes CronJob). Exits after a single pass.
 */

function createLoggerWithContext(ctx: string) {
  return {
    info: (msg: string, meta?: Record<string, unknown>) => console.log(`[${ctx}] ${msg}`, meta ?? ""),
    error: (msg: string, meta?: Record<string, unknown>) => console.error(`[${ctx}] ${msg}`, meta ?? ""),
    warn: (msg: string, meta?: Record<string, unknown>) => console.warn(`[${ctx}] ${msg}`, meta ?? ""),
  };
}
import { config } from "./config.js";
import {
  type EmailAccount,
  processAllAccounts,
} from "./email-intake-worker.js";

const logger = createLoggerWithContext("worker-email");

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
  logger.info("Email intake worker starting", {
    pollIntervalMs: config.pollIntervalMs,
  });

  const accounts = await loadAccounts();

  if (accounts.length === 0) {
    logger.info("No email accounts configured — nothing to do");
    return;
  }

  logger.info(`Processing ${accounts.length} email account(s)`);

  const stats = await processAllAccounts(accounts);

  logger.info("Email intake run complete", {
    accountsProcessed: stats.accountsProcessed,
    emailsScanned: stats.emailsScanned,
    invoicesFound: stats.invoicesFound,
    attachmentsUploaded: stats.attachmentsUploaded,
    errors: stats.errors,
  });

  if (stats.errors > 0) {
    logger.warn(`Finished with ${stats.errors} error(s)`);
  }
}

await main();
