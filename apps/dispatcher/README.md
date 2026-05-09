# @invoiceprocessor/dispatcher

Notification dispatcher service (Bun + Hono on Cloud Run).

Handles two roles in the notification pipeline:

1. **Pub/Sub consumer** — receives activity event IDs via HTTP push and dispatches notifications (in-app + email)
2. **Cron housekeeping** — periodic reconciler for stale events, failed email retries, and reminder scanning

## Endpoints

| Method | Path | Purpose | Trigger |
|--------|------|---------|---------|
| `POST` | `/dispatch` | Process one activity event | Pub/Sub push |
| `POST` | `/reconcile` | Retry stale events + failed emails | Cloud Scheduler (every 2 min) |
| `POST` | `/reminders/scan` | Scan for stale invoices, create reminder events | Cloud Scheduler (hourly) |
| `GET` | `/health` | Health check | Cloud Run probe |

## Local Development

### 1. Prerequisites

- [Bun](https://bun.sh) 1.3+
- Access to a Supabase database (staging recommended for local dev)
- Valid credentials for Supabase service role key

### 2. Create `.env`

Copy the template and fill in real values:

```bash
cd apps/dispatcher
cp .env.example .env
```

Bun auto-loads `.env` — no extra flags or shell commands needed.

See [.env.example](.env.example) for all variables and their descriptions. `.env` is gitignored — never commit real credentials.

Credentials for the staging environment live in `infra/staging.tfvars` (also gitignored).

### 3. Install Dependencies

From the monorepo root:

```bash
bun install
```

### 4. Run the Dispatcher

```bash
cd apps/dispatcher
bun run dev
```

You should see:

```
{"level":"info","service":"dispatcher","message":"deps.initialized"}
{"level":"info","service":"dispatcher","message":"server.started","port":8082}
```

The service is now listening on `http://localhost:8082`.

## Manual Testing

### Health Check

```bash
curl.exe http://localhost:8082/health
# → {"status":"ok"}
```

### Review Reminder Scan

Scans invoices stuck in `ready_for_review` for more than `REMINDER_STALE_HOURS` and creates reminder events. Uses a dedupe key of `review-reminder:{invoice_id}:{YYYY-MM-DD}` so it's safe to run repeatedly.

```bash
curl.exe -X POST http://localhost:8082/reminders/scan
```

Expected response:

```json
{
  "scanners": [
    {
      "scanner": "review-reminder",
      "scanned": 5,
      "created": 5,
      "skipped": 0,
      "errors": 0
    }
  ],
  "elapsed_ms": 234
}
```

**Second run on the same day:**

```json
{
  "scanners": [
    {
      "scanner": "review-reminder",
      "scanned": 5,
      "created": 0,
      "skipped": 5,
      "errors": 0
    }
  ],
  "elapsed_ms": 180
}
```

All skipped — the dedupe key blocked duplicate reminders for the same day.

### Dispatch the Created Reminder Events

Reminder events are created with `notification_status='pending'`. To actually send notifications + emails, trigger the reconciler (which normally runs on a cron):

```bash
curl.exe -X POST http://localhost:8082/reconcile
```

> Note: `/reconcile` Pass 1 only picks up events older than 2 minutes. If you just ran `/reminders/scan`, wait ~2 minutes before calling `/reconcile`.

Expected response:

```json
{
  "events_dispatched": 5,
  "events_failed": 0,
  "emails_retried": 0,
  "emails_failed": 0,
  ...
}
```

With `EMAIL_PROVIDER=console`, emails are logged to stdout instead of being sent through Brevo:

```
Console email -> user@example.com | Subject: [Invoice Intelligence] Invoice awaiting review | Body length: 1026
```

### Verify in the Database

```sql
-- Reminder events created
SELECT id, resource_id, notification_status, dedupe_key, payload
FROM activity_events
WHERE event_type = 'invoice.review_reminder'
ORDER BY created_at DESC
LIMIT 10;

-- In-app notifications created
SELECT un.id, un.title, un.body, un.cta_url, u.email
FROM user_notifications un
JOIN users u ON u.id = un.recipient_user_id
WHERE un.activity_event_id IN (
  SELECT id FROM activity_events WHERE event_type = 'invoice.review_reminder'
)
ORDER BY un.created_at DESC;

-- Email delivery tracking
SELECT d.provider, d.status, d.sent_at
FROM notification_deliveries d
JOIN user_notifications un ON un.id = d.user_notification_id
WHERE un.activity_event_id IN (
  SELECT id FROM activity_events WHERE event_type = 'invoice.review_reminder'
);
```

### Clean Up After Testing

```sql
DELETE FROM activity_events WHERE event_type = 'invoice.review_reminder';
-- This cascades to user_notifications and notification_deliveries via foreign keys
```

## Architecture

### Dispatch Flow

```
POST /dispatch (Pub/Sub push)
  └─→ dispatchEvent(deps, eventId)
       ├─ CAS claim: pending → processing
       ├─ Cooldown check (suppress noisy events)
       ├─ Resolve recipients (by notification_policy)
       ├─ Filter by user preferences (in-app / email)
       ├─ Render templates (title + body + CTA)
       ├─ Insert user_notifications / admin_notifications
       ├─ Send emails via EmailSenderPort
       │     └─ Track in notification_deliveries
       └─ Mark event as dispatched
```

The same `dispatchEvent()` function runs for real-time Pub/Sub pushes and reconcile Pass 1 stale event recovery, protected by a CAS claim against races.

### Reminder Scanner Framework

The reminder system uses a pluggable scanner pattern under [src/reminders/](src/reminders/):

- [types.ts](src/reminders/types.ts) — `ReminderScanner` interface
- [registry.ts](src/reminders/registry.ts) — scanner registry (`createScanners()`)
- [review-reminder.ts](src/reminders/review-reminder.ts) — first implementation

To add a new reminder type:

1. Create a new class implementing `ReminderScanner`
2. Register it in `createScanners()`
3. Add the event type to:
   - `apps/dispatcher/src/models.ts` (`ActivityEventType`)
   - `packages/notifications/src/types.ts` (`ActivityEventType`)
   - `apps/dispatcher/src/template-renderer.ts` (`INAPP_TEMPLATES`)
   - A new DB migration for the `activity_events.event_type` CHECK constraint

The `/reminders/scan` endpoint automatically picks up new scanners via the registry.

## Running Tests

```bash
# From repo root
cd apps/dispatcher
bun test

# Or via turbo from repo root
bunx turbo test --filter=@invoiceprocessor/dispatcher

# Typecheck
bunx turbo typecheck --filter=@invoiceprocessor/dispatcher
```

## Environment Variables Reference

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SUPABASE_URL` | ✅ | — | Supabase project URL |
| `SUPABASE_SECRET_KEY` | ✅ | — | Supabase service role key |
| `APP_URL` | | `""` | Base URL for email CTA links |
| `EMAIL_PROVIDER` | | `console` | `console` or `brevo` |
| `BREVO_API_KEY` | if Brevo | — | Brevo API key |
| `BREVO_SENDER_EMAIL` | if Brevo | — | From address for outgoing emails |
| `BREVO_SENDER_NAME` | | `Invoice Intelligence` | Display name for sender |
| `REMINDER_STALE_HOURS` | | `48` | Hours before first review reminder |
| `REMINDER_MAX_COUNT` | | `5` | Max reminders per invoice |
| `PORT` | | `8080` | HTTP port (dev script sets `8082`) |
| `LOG_LEVEL` | | `INFO` | Logging level |
