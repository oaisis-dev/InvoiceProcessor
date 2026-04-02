/**
 * Notification dispatcher -- Hono service for fan-out of activity events.
 *
 * Receives Pub/Sub push messages containing activity_event_id, resolves
 * recipients, creates user/admin notifications, and sends emails.
 *
 * Endpoints:
 *   POST /dispatch   -- Pub/Sub push (one event per request)
 *   POST /reconcile  -- Cloud Scheduler (picks up stale events + retries failed emails)
 *   GET  /health     -- health check
 */

import { Hono } from "hono";
import {
  dispatchEvent,
  loadNotificationForDelivery,
  type DispatchDeps,
} from "./dispatch-event.ts";

const RECONCILE_BATCH_LIMIT = 100;
const DELIVERY_RETRY_LIMIT = 50;

const app = new Hono<{ Variables: { deps: DispatchDeps } }>();

let _deps: DispatchDeps | null = null;

/** Call once at startup to wire dependencies. */
export function initDeps(deps: DispatchDeps): void {
  _deps = deps;
}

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
      console.error("dispatch.no_message_data");
      return c.text("No message data", 200);
    }

    const decoded = atob(messageData);
    const payload = JSON.parse(decoded) as { activity_event_id?: string };
    const eventId = payload.activity_event_id;

    if (!eventId) {
      console.error("dispatch.missing_event_id");
      return c.text("Missing event_id", 200);
    }

    const deps = c.get("deps");
    await dispatchEvent(deps, eventId);
    return c.text("OK", 200);
  } catch (err) {
    console.error("dispatch.envelope_error", err);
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
      console.error(`Reconcile failed for event ${event.id}:`, err);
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
        console.warn(
          `No notification found for delivery ${deliveryId}, skipping`,
        );
        continue;
      }

      await emailSender.send({
        to_email: notif.email,
        to_name: notif.display_name,
        subject: notif.subject,
        html_content: notif.html_content,
      });
      await deliveryRepo.markSent(deliveryId, null);
      emailsRetried++;
    } catch (err) {
      console.error(`Email retry failed for delivery ${deliveryId}:`, err);
      await deliveryRepo.markFailed(deliveryId, String(err).slice(0, 500));
      emailsFailed++;
    }
  }

  const elapsedMs = Math.round(performance.now() - start);
  console.info(
    `Reconcile complete: events_dispatched=${eventsDispatched}, events_failed=${eventsFailed}, emails_retried=${emailsRetried}, emails_failed=${emailsFailed}, total_stale=${staleEvents.length}, total_retriable=${retriable.length}, elapsed_ms=${elapsedMs}`,
  );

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

const port = Number(process.env.PORT) || 8080;

Bun.serve({ fetch: app.fetch, port });

console.info(`Dispatcher listening on port ${port}`);

export default app;
