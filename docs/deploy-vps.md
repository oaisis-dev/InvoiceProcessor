# VPS deploy (Depot registry → Coolify)

Self-hosted replacement for the per-service Cloud Run deploy workflows. Driven by
[`.depot/workflows/deploy-vps.yml`](../.depot/workflows/deploy-vps.yml).

> During the migration soak the Cloud Run deploy workflows
> (`deploy-frontend.yml`, `deploy-backend-api.yml`, `deploy-dispatcher.yml`, …)
> are kept intact as the **warm rollback**. Do not delete them until cutover +
> soak are complete (see the cutover runbook).

## What runs where

| Service | Host | Notes |
|---|---|---|
| `dashboard` (Next.js) | **VPS** (Coolify) | public via Cloudflare |
| `api` (Hono) | **VPS** (Coolify) | public via Cloudflare |
| `queue-runner` (enqueue front-door) | **VPS** (Coolify) | **internal only** — `QUEUE_ROLE=enqueue` (dashboard/api publish here; consumes nothing) |
| `queue-runner` (both consumers) | **Workstation** | `QUEUE_ROLE=both QUEUE_TASKS=invoice_process,notification_dispatch` |
| `worker-invoice`, `ocr-service` | **Workstation** | the heavy pipeline |
| `dispatcher` (Hono) | **Workstation** | consumes `notification_dispatch`; self-schedules reconcile + reminders |
| `worker-email` | **Workstation** | email intake poll loop (populates the Supabase inbox) |
| `mcp-server` | **not deployed** | stdio-only; not an HTTP service |

The workstation services dial **out** to Supabase (the queue) and never need
inbound ports. The VPS only needs inbound `443`/`80` from Cloudflare (see the
Tier C firewall checklist).

## Images: Depot registry

`deploy-vps.yml` runs `depot build --save`, which stores each image in the Depot
registry (project `x7r5zdc8f6`, from `depot.json`) under two tags:

- `registry.depot.dev/x7r5zdc8f6:<service>-latest` — moving tag Coolify pulls.
- `registry.depot.dev/x7r5zdc8f6:<service>-<git-sha>` — immutable, for rollback.

`dashboard` is a Next.js build, so its `NEXT_PUBLIC_*` values are inlined at
**build time** — the workflow passes them as `--build-arg` from repo/environment
`vars` (they ship in the client bundle, so they are not secret). `api` and
`queue-runner` are plain Bun images with no build args.

### Registry retention

Depot has no "keep last N" CLI flag — set **tag-count retention on the Depot
project** (Depot dashboard → project → registry settings) so old
`<service>-<sha>` tags are pruned automatically. Manual prune if needed:
`depot image rm <tag> --project x7r5zdc8f6`.

## Coolify setup (one-time, owner)

1. **Add the Depot registry** as a private registry in Coolify:
   - URL `registry.depot.dev`, username `x-token`, password = a Depot **pull
     token** (`depot pull-token --project x7r5zdc8f6`). Pull tokens are
     long-lived registry credentials; store as a Coolify secret.
2. **Create one resource per VPS service** (`dashboard`, `api`, `queue-runner`)
   using image `registry.depot.dev/x7r5zdc8f6:<service>-latest`, container port
   **8080**:
   - `dashboard`, `api` → assign the public domain (behind Cloudflare).
   - `queue-runner` → **no public domain, no exposed port**; dashboard + api
     reach it over Coolify's internal network (`http://queue-runner:8080`).
3. Set each resource's **runtime env** (Coolify secrets) — the app-level env,
   not the build args. The VPS `queue-runner` runs **`QUEUE_ROLE=enqueue`** — a
   pure enqueue front-door (dashboard + api publish here; it consumes nothing,
   because both task handlers live on the workstation); `DATABASE_URL` = Supabase
   **session pooler** (see `apps/queue-runner/.env.example`).
4. Note each resource's **UUID** (Coolify → resource → General) for the deploy
   webhook below.

## Required CI secrets / vars (Depot CI)

Set with `depot ci secrets add --repo oaisis-dev/InvoiceProcessor …` (secrets) or
in the repo/environment **Variables** (non-secret):

**Secrets**
- `DEPOT_TOKEN` — optional inside Depot CI (OIDC provides it); required if run elsewhere.
- `COOLIFY_API_URL` — Coolify base URL (private, e.g. reachable over the VPS network / tunnel).
- `COOLIFY_API_TOKEN` — Coolify API token (deploy scope).
- `SENTRY_AUTH_TOKEN` — dashboard source-map upload (build).

**Vars** (non-secret)
- `COOLIFY_UUID_DASHBOARD`, `COOLIFY_UUID_API`, `COOLIFY_UUID_QUEUE_RUNNER` — resource UUIDs. A redeploy step is skipped if its UUID var is empty.
- `NEXT_PUBLIC_*` — the dashboard build args (Supabase URL / publishable key, Clerk publishable key + domain, `NEXT_PUBLIC_API_URL`, Stripe publishable key, etc. — the full list is in the Dockerfile and the workflow). Unset ones are simply skipped.
- `SENTRY_ORG`, `SENTRY_PROJECT`.

## Running a deploy

Manual only during the migration:

```sh
# build + deploy everything
depot ci dispatch --repo oaisis-dev/InvoiceProcessor \
  --workflow deploy-vps.yml --ref feature/gcp-migration --input service=all

# a single service, build only (no Coolify redeploy)
depot ci dispatch --repo oaisis-dev/InvoiceProcessor \
  --workflow deploy-vps.yml --ref feature/gcp-migration \
  --input service=dashboard --input deploy=false
```

The `build` job saves the images; the `deploy` job hits each Coolify resource's
`GET /api/v1/deploy?uuid=…&force=true` to force a re-pull + redeploy.

## Workstation stack

Everything except dashboard/api/queue-runner runs on the workstation(s), wired by
[`docker-compose.workstation.yml`](../docker-compose.workstation.yml) (copy
`.env.workstation.example` → `.env.workstation`, then
`docker compose -f docker-compose.workstation.yml up -d --build`). Images are
**built locally** from the repo — nothing here is pushed to a registry.

- `queue-runner`: **`QUEUE_ROLE=both`**, `QUEUE_TASKS=invoice_process,notification_dispatch`,
  `WORKER_INVOICE_URL=http://worker-invoice:8080`, `DISPATCHER_URL=http://dispatcher:8080`,
  `DATABASE_URL` = Supabase session pooler, `QUEUE_CONCURRENCY=2`. `both` (not
  `consume`) because `worker-invoice` publishes notifications to its
  `/enqueue/notification`; `QUEUE_TASKS` scopes consumption to the handlers on
  this box.
- `worker-invoice`: `OCR_SERVICE_URL=http://ocr-service:8081`,
  `QUEUE_RUNNER_URL=http://queue-runner:8080`, Supabase creds.
- `ocr-service`: `OCR_GEMINI_API_KEY`, `OCR_SUPABASE_*` creds.
- `dispatcher`: `DISPATCHER_SCHEDULER_ENABLED=true` (self-schedules reconcile +
  reminders in-process — replaces Cloud Scheduler), `EMAIL_PROVIDER`/`BREVO_*`,
  Supabase creds. **Enable the scheduler only here**, and pause the GCP Cloud
  Scheduler jobs at cutover, so the passes don't double-run during soak.
- `worker-email`: self-looping poll (`--once` dropped in the compose),
  `POLL_INTERVAL_MS`, `EMAIL_TOKEN_ENCRYPTION_KEY`, Supabase + provider creds. It
  only populates the Supabase email inbox; invoice creation + enqueue happens in
  the dashboard `inbox/process` route on the VPS, so it needs no queue-runner.

No inbound exposure — each service dials out to Supabase and reaches its
siblings over the compose network. Split across multiple boxes by scoping
`QUEUE_TASKS` per box (see the compose header).
