# Cutover runbook: Cloud Run → VPS + workstation

Moves production off GCP Cloud Run to the Hostinger VPS (web tier) + workstation
(compute), keeping Cloud Run as a **warm rollback** through the soak. Read
alongside [deploy-vps.md](deploy-vps.md).

Topology after cutover:

- **VPS (Coolify):** dashboard, api (public via Cloudflare); queue-runner
  `QUEUE_ROLE=enqueue` (internal-only enqueue front-door).
- **Workstation(s):** queue-runner (both consumers), worker-invoice, ocr-service,
  dispatcher (self-schedules reconcile + reminders), worker-email (poll loop).
- **Queue:** Graphile Worker on Supabase (replaces Pub/Sub).
- **Admin:** stays on Cloud Run initially (DNS-only); maintenance-mode toggle is
  off (see below).

## 0. Pre-cutover gates

- [ ] Tier C box lockdown done: hPanel firewall (443/80 ← Cloudflare only, 22 ←
      you), Coolify panel private, dispatcher/queue-runner have no public domain.
- [ ] Tier D: Depot registry added to Coolify (pull token); the **3** resources
      (dashboard, api, queue-runner) created; CI `vars`/`secrets` +
      `COOLIFY_UUID_*` set (deploy-vps.md).
- [ ] Images built: `depot ci dispatch --workflow deploy-vps.yml --input service=all --input deploy=false`.
- [ ] Runtime env set in Coolify for the VPS services (queue-runner
      `QUEUE_ROLE=enqueue` + Supabase **session pooler** `DATABASE_URL`; dashboard
      live Stripe/Clerk). `MAINTENANCE_MODE_ENABLED` left **unset**.
      `CHAT_AGENT_URL` left **unset** (chat stays disabled → 503).
      `LOCAL_DISPATCHER_URL` left **unset** on the VPS (so dispatch stays
      queue-only — no synchronous call into the no-inbound workstation).
- [ ] Workstation compose up (`docker compose -f docker-compose.workstation.yml
      up -d --build`): queue-runner (`QUEUE_ROLE=both`,
      `QUEUE_TASKS=invoice_process,notification_dispatch`), worker-invoice,
      ocr-service, dispatcher, worker-email — all reach Supabase over the session
      pooler (IPv4). Fill `.env.workstation` (incl. `EMAIL_TOKEN_ENCRYPTION_KEY`,
      `BREVO_*`).
- [ ] **Live extraction test passes** end-to-end against VPS+workstation while
      DNS still points at Cloud Run (hit the VPS origin directly / hosts
      override): upload → OCR (real paid Gemini key) → review → approve.

## 1. Cutover (flip order)

1. Deploy the VPS web tier: `depot ci dispatch --workflow deploy-vps.yml --input service=all`.
2. Confirm workstation consumers are draining the queue (enqueue a test invoice;
   watch it process on the workstation).
3. Health-check each VPS service (`/health`) and the full pipeline once more.
4. **Flip Cloudflare** origin/DNS for `invoice.openoaisis.com` from the Cloud Run
   service to the VPS. Keep **Full (strict)** TLS; keep the Cloudflare-IP
   firewall allowlist.
5. **Hand off the dispatcher cron:** pause the GCP Cloud Scheduler jobs
   (reconcile + reminders), then set `DISPATCHER_SCHEDULER_ENABLED=true` in
   `.env.workstation` and restart the workstation dispatcher
   (`docker compose -f docker-compose.workstation.yml up -d dispatcher`). Do both
   together so the passes never double-run. (On rollback, reverse: scheduler off,
   re-enable the GCP jobs.)
6. Watch logs + error rate for the first traffic. Cloud Run stays deployed and
   warm.

## 2. Rollback (warm — during soak)

Trigger: elevated errors, queue not draining, or a pipeline regression.

1. Flip Cloudflare origin/DNS back to the Cloud Run frontend/api.
2. Cloud Run is still deployed and reads Secret Manager `latest` — **do not
   rotate secrets before soak completes** (rotation would break this warm path).
3. Queue safety: enqueue is idempotent (`jobKey`) and the pipeline holds a
   per-invoice lock, so a brief period of both consumers pulling cannot
   double-process. Let in-flight jobs finish, then stop the workstation
   consumer if fully rolled back.

## 3. Post-soak (only once stable)

- [ ] **Rotate** the live Stripe / Clerk / Supabase keys (were plaintext in
      `infra/terraform.tfvars`). Deferred until here on purpose — Cloud Run
      reads Secret Manager `latest`, so rotating mid-soak breaks warm rollback.
      Update Coolify + workstation env with the rotated values.
- [ ] Decommission GCP (checklist below).
- [ ] Disable/delete the Cloud Run deploy workflows (`deploy-frontend.yml`,
      `deploy-backend-api.yml`, `deploy-dispatcher.yml`, `deploy-ts-worker-invoice.yml`,
      `deploy-worker-email-intake.yml`, `deploy-ocr-service.yml`) once nothing
      deploys to Cloud Run.

## 4. GCP decommission checklist

Do **after** rollback is no longer needed and secrets are rotated.

- [ ] **Cloud Run services**: delete frontend, backend-api, notification-dispatcher,
      invoice-worker-ts (+ OCR sidecar), worker-email. Decide admin last (it may
      stay on Cloud Run; if moved, delete it too).
- [ ] **Pub/Sub**: delete topics + push subscriptions `invoice-processing`,
      `notification-dispatch` (now replaced by the Graphile queue).
- [ ] **Cloud Scheduler**: delete the dispatcher/reminder + email-poll jobs
      (now cron in Coolify / the workstation).
- [ ] **Artifact Registry**: delete the `invoice-intelligence` repo images
      (images now live in the Depot registry).
- [ ] **Secret Manager**: delete the migrated secrets *after* they are rotated
      and re-homed in Coolify/workstation env.
- [ ] **WIF**: the `github-actions` pool has `github` + `depot` providers. Depot
      CI now builds to the Depot registry (no GCP), so remove the GCP WIF
      pool/providers once no workflow authenticates to GCP.
- [ ] **OCR invoker stopgap**: the `allUsers:run.invoker` binding on prod/staging
      OCR is moot once Cloud Run OCR is deleted (tracked in docs/tech-debt.md).
- [ ] **Legacy GCS bucket**: confirmed no live data (storage is Supabase) — delete.
- [ ] **Terraform**: `terraform destroy` the `cloud_run_*.tf` + Pub/Sub + scheduler
      resources; keep state clean. Watch the known env-var positional drift in the
      prod plan before applying anything.
- [ ] Close out the stale `depot-migrate-secrets-*` branches.

## Feature notes

- **Maintenance mode** (`apps/admin` → Cloud Run traffic tagging) is now OPT-IN
  via `MAINTENANCE_MODE_ENABLED=true`. Unset on the VPS / post-decommission, so
  the admin shows "not available on this deployment" instead of erroring. It has
  no VPS equivalent yet; if needed, reimplement as a Cloudflare/app-level flag.
- **Chat** is gated by `CHAT_AGENT_URL` (unset → 503) and only fetches a GCP ID
  token when `K_SERVICE` is set (Cloud Run). Off-GCP it never touches the
  metadata server; leave `CHAT_AGENT_URL` unset to keep it disabled.
