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
  const start = performance.now();
  const deps = c.get("deps");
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
      logger.error("reconcile.event_failed", {
        request_id: c.get("request_id"),
        activity_event_id: event.id,
        error: {
          type: err instanceof Error ? err.constructor.name : "unknown",
          message: err instanceof Error ? err.message : String(err),
        },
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
        logger.warn("reconcile.delivery_no_notification", {
          request_id: c.get("request_id"),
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
      logger.error("reconcile.email_retry_failed", {
        request_id: c.get("request_id"),
        delivery_id: deliveryId,
        error: {
          type: err instanceof Error ? err.constructor.name : "unknown",
          message: err instanceof Error ? err.message : String(err),
        },
      });
      await deliveryRepo.markFailed(deliveryId, String(err).slice(0, 500));
      emailsFailed++;
    }
  }

  const elapsedMs = Math.round(performance.now() - start);

  logger.info("reconcile.complete", {
    request_id: c.get("request_id"),
    events_dispatched: eventsDispatched,
    events_failed: eventsFailed,
    emails_retried: emailsRetried,
    emails_failed: emailsFailed,
    total_stale: staleEvents.length,
    total_retriable: retriable.length,
    duration_ms: elapsedMs,
  });

  return c.json({
    events_dispatched: eventsDispatched,
    events_failed: eventsFailed,
    emails_retried: emailsRetried,
    emails_failed: emailsFailed,
    total_stale: staleEvents.length,
    total_retriable: retriable.length,
    elapsed_ms: elapsedMs,
  });
});

app.post("/reminders/scan", async (c) => {
  const start = performance.now();
  const deps = c.get("deps");
  const scanners = createScanners();
  const results: ReminderScanResult[] = [];

  for (const scanner of scanners) {
    try {
      const result = await scanner.scan({ db: deps.db });
      results.push(result);
      logger.info("reminders.scanner_complete", {
        request_id: c.get("request_id"),
        ...result,
      });
    } catch (err) {
      logger.error("reminders.scanner_failed", {
        request_id: c.get("request_id"),
        scanner: scanner.name,
        error: {
          type: err instanceof Error ? err.constructor.name : "unknown",
          message: err instanceof Error ? err.message : String(err),
        },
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

  logger.info("reminders.scan_complete", {
    request_id: c.get("request_id"),
    scanners: results.length,
    duration_ms: elapsedMs,
  });

  const allFailed = results.length > 0 && results.every((r) => r.errors > 0);
  const status = allFailed ? 500 : 200;

  return c.json({ scanners: results, elapsed_ms: elapsedMs }, status);
});

// Wire dependencies from environment at startup.
try {
  initDeps(buildDispatchDeps());
  logger.info("deps.initialized", {});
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

export default app;
