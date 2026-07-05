/**
 * Notification dispatcher -- Hono service for fan-out of activity events.
 *
 * Receives Pub/Sub push messages containing activity_event_id, resolves
 * recipients, creates user/admin notifications, and sends emails.
 *
 * Endpoints:
 *   POST /dispatch        -- Pub/Sub push (one event per request)
 *   POST /reconcile       -- Cloud Scheduler (picks up stale events + retries failed emails)
 *   POST /reminders/scan  -- Cloud Scheduler (scans for stale invoices, creates reminders)
 *   GET  /health          -- health check
 */

import { Hono } from "hono";
import { createLogger, requestLogging, type Logger } from "@invoiceprocessor/shared";
import { buildDispatchDeps } from "./bootstrap.ts";
import {
  dispatchEvent,
  loadNotificationForDelivery,
  type DispatchDeps,
} from "./dispatch-event.ts";
import { createScanners } from "./reminders/registry.ts";
import type { ReminderScanResult } from "./reminders/types.ts";

const RECONCILE_BATCH_LIMIT = 100;
const DELIVERY_RETRY_LIMIT = 50;

const logger = createLogger({ service: "dispatcher" });

/** Parse a positive integer env var; fall back on unset/invalid/<=0. */
function intFromEnv(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const errFields = (err: unknown) => ({
  type: err instanceof Error ? err.constructor.name : "unknown",
  message: err instanceof Error ? err.message : String(err),
});

// --- reconcile + reminders logic (shared by HTTP handlers AND the internal
// scheduler). These were POST endpoints triggered by Cloud Scheduler; off Cloud
// Run the scheduler (below) drives them in-process instead. ---

type ReconcileResult = {
  events_dispatched: number;
  events_failed: number;
  emails_retried: number;
  emails_failed: number;
  total_stale: number;
  total_retriable: number;
  elapsed_ms: number;
};

async function runReconcile(
  deps: DispatchDeps,
  log: Logger,
  requestId: string,
): Promise<ReconcileResult> {
  const start = performance.now();
  const { eventRepo, deliveryRepo, emailSender } = deps;

  // --- Pass 1: stale events ---
  const staleEvents = await eventRepo.listStale(2);
  let eventsDispatched = 0;
  let eventsFailed = 0;

  for (const event of staleEvents.slice(0, RECONCILE_BATCH_LIMIT)) {
    try {
      await dispatchEvent(deps, event.id);
      eventsDispatched++;
    } catch (err) {
      log.error("reconcile.event_failed", {
        request_id: requestId,
        activity_event_id: event.id,
        error: errFields(err),
      });
      eventsFailed++;
    }
  }

  // --- Pass 2: failed email deliveries ---
  const retriable = await deliveryRepo.listRetriable(3, 1, DELIVERY_RETRY_LIMIT);
  let emailsRetried = 0;
  let emailsFailed = 0;

  for (const delivery of retriable) {
    const deliveryId = delivery.id as string;
    try {
      const notif = await loadNotificationForDelivery(deps, delivery);
      if (!notif) {
        log.warn("reconcile.delivery_no_notification", {
          request_id: requestId,
          delivery_id: deliveryId,
        });
        continue;
      }

      await emailSender.send({
        toEmail: notif.email,
        toName: notif.displayName ?? null,
        subject: notif.subject,
        htmlContent: notif.htmlContent,
      });
      await deliveryRepo.markSent(deliveryId, null);
      emailsRetried++;
    } catch (err) {
      log.error("reconcile.email_retry_failed", {
        request_id: requestId,
        delivery_id: deliveryId,
        error: errFields(err),
      });
      await deliveryRepo.markFailed(deliveryId, String(err).slice(0, 500));
      emailsFailed++;
    }
  }

  const elapsedMs = Math.round(performance.now() - start);

  log.info("reconcile.complete", {
    request_id: requestId,
    events_dispatched: eventsDispatched,
    events_failed: eventsFailed,
    emails_retried: emailsRetried,
    emails_failed: emailsFailed,
    total_stale: staleEvents.length,
    total_retriable: retriable.length,
    duration_ms: elapsedMs,
  });

  return {
    events_dispatched: eventsDispatched,
    events_failed: eventsFailed,
    emails_retried: emailsRetried,
    emails_failed: emailsFailed,
    total_stale: staleEvents.length,
    total_retriable: retriable.length,
    elapsed_ms: elapsedMs,
  };
}

async function runRemindersScan(
  deps: DispatchDeps,
  log: Logger,
  requestId: string,
): Promise<{ scanners: ReminderScanResult[]; allFailed: boolean; elapsed_ms: number }> {
  const start = performance.now();
  const scanners = createScanners();
  const results: ReminderScanResult[] = [];

  for (const scanner of scanners) {
    try {
      const result = await scanner.scan({ db: deps.db });
      results.push(result);
      log.info("reminders.scanner_complete", {
        request_id: requestId,
        ...result,
      });
    } catch (err) {
      log.error("reminders.scanner_failed", {
        request_id: requestId,
        scanner: scanner.name,
        error: errFields(err),
      });
      results.push({
        scanner: scanner.name,
        scanned: 0,
        created: 0,
        skipped: 0,
        errors: 1,
      });
    }
  }

  const elapsedMs = Math.round(performance.now() - start);

  log.info("reminders.scan_complete", {
    request_id: requestId,
    scanners: results.length,
    duration_ms: elapsedMs,
  });

  const allFailed = results.length > 0 && results.every((r) => r.errors > 0);
  return { scanners: results, allFailed, elapsed_ms: elapsedMs };
}

/**
 * In-process scheduler for reconcile + reminders. Replaces the Cloud Scheduler
 * HTTP triggers on a no-inbound workstation. OFF by default
 * (DISPATCHER_SCHEDULER_ENABLED=true to enable) so it does NOT double-run
 * against the Cloud Run dispatcher + Cloud Scheduler during the migration soak —
 * enable it on the workstation dispatcher only, in lockstep with pausing the
 * GCP scheduler jobs at cutover.
 */
function scheduleTask(
  name: string,
  intervalMs: number,
  run: () => Promise<unknown>,
  log: Logger,
): void {
  let running = false; // skip a tick if the previous run is still going
  setInterval(() => {
    void (async () => {
      if (running) {
        log.warn("scheduler.skip_overlap", { task: name });
        return;
      }
      running = true;
      try {
        await run();
      } catch (err) {
        log.error("scheduler.task_failed", { task: name, error: errFields(err) });
      } finally {
        running = false;
      }
    })();
  }, intervalMs);
}

function startInternalScheduler(deps: DispatchDeps, log: Logger): void {
  if (process.env.DISPATCHER_SCHEDULER_ENABLED !== "true") return;
  const reconcileMs = intFromEnv("DISPATCHER_RECONCILE_INTERVAL_MS", 120_000);
  const remindersMs = intFromEnv("DISPATCHER_REMINDERS_INTERVAL_MS", 3_600_000);
  log.info("scheduler.enabled", {
    reconcile_interval_ms: reconcileMs,
    reminders_interval_ms: remindersMs,
  });
  scheduleTask("reconcile", reconcileMs, () => runReconcile(deps, log, "cron-reconcile"), log);
  scheduleTask("reminders_scan", remindersMs, () => runRemindersScan(deps, log, "cron-reminders"), log);
}

type AppVars = { deps: DispatchDeps; logger: Logger; request_id: string };
const app = new Hono<{ Variables: AppVars }>();

let _deps: DispatchDeps | null = null;

/** Call once at startup to wire dependencies. */
export function initDeps(deps: DispatchDeps): void {
  _deps = deps;
}

// Structured request logging with tail sampling
app.use(
  "*",
  requestLogging({
    service: "dispatcher",
    p99LatencyMs: 5000,
    sampleRate: 0.05,
  }),
);

app.use("*", async (c, next) => {
  if (!_deps) {
    return c.text("Service not initialized", 503);
  }
  c.set("deps", _deps);
  await next();
});

app.get("/health", (c) => c.json({ status: "ok" }));

app.post("/dispatch", async (c) => {
  try {
    const envelope = await c.req.json<{
      message?: { data?: string };
    }>();

    const messageData = envelope?.message?.data;
    if (!messageData) {
      logger.warn("dispatch.no_message_data", {
        request_id: c.get("request_id"),
      });
      return c.text("No message data", 200);
    }

    const decoded = atob(messageData);
    const payload = JSON.parse(decoded) as { activity_event_id?: string };
    const eventId = payload.activity_event_id;

    if (!eventId) {
      logger.warn("dispatch.missing_event_id", {
        request_id: c.get("request_id"),
      });
      return c.text("Missing event_id", 200);
    }

    const deps = c.get("deps");
    await dispatchEvent(deps, eventId);

    logger.info("dispatch.success", {
      request_id: c.get("request_id"),
      activity_event_id: eventId,
    });

    return c.text("OK", 200);
  } catch (err) {
    logger.error("dispatch.envelope_error", {
      request_id: c.get("request_id"),
      error: {
        type: err instanceof Error ? err.constructor.name : "unknown",
        message: err instanceof Error ? err.message : String(err),
      },
    });
    // Ack to prevent infinite retry -- reconciler will pick up stale events
    return c.text("Internal error", 200);
  }
});

app.post("/reconcile", async (c) => {
  const result = await runReconcile(c.get("deps"), logger, c.get("request_id"));
  return c.json(result);
});

app.post("/reminders/scan", async (c) => {
  const { scanners, allFailed, elapsed_ms } = await runRemindersScan(
    c.get("deps"),
    logger,
    c.get("request_id"),
  );
  return c.json({ scanners, elapsed_ms }, allFailed ? 500 : 200);
});

// Wire dependencies from environment at startup.
try {
  const deps = buildDispatchDeps();
  initDeps(deps);
  logger.info("deps.initialized", {});
  // No-op unless DISPATCHER_SCHEDULER_ENABLED=true (workstation only).
  startInternalScheduler(deps, logger);
} catch (err) {
  logger.error("deps.init_failed", {
    error: {
      type: err instanceof Error ? err.constructor.name : "unknown",
      message: err instanceof Error ? err.message : String(err),
    },
  });
  process.exit(1);
}

const port = Number(process.env.PORT) || 8080;

Bun.serve({ fetch: app.fetch, port });

logger.info("server.started", { port });

export { app };
