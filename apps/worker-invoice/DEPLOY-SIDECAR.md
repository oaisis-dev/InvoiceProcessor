# Deploy TS worker to staging as a sidecar

One-time setup to run the TypeScript worker **alongside** the existing Python `invoice-worker-staging`, so you can validate the TS stack in real staging traffic before cutting over.

## What gets created

| Resource | Name |
| --- | --- |
| Cloud Run service | `invoice-worker-ts-staging` |
| Pub/Sub push subscription | `invoice-processing-staging-push-ts` |

Both live alongside the existing Python service + subscription. Flip traffic by enabling/disabling subscriptions.

## Prerequisites

The deploy workflow (`.github/workflows/deploy-ts-worker-invoice.yml`) triggers on pushes to the `feature/bun-hono-migration` branch — **no merge to main required**. Python worker keeps running in `invoice-worker-staging` via whatever is on `main`.

Apply the migration manually in Supabase SQL editor:
- `db/migrations/0056_multi_invoice_siblings/migration.sql`

## Step 1 — Deploy Cloud Run service

The workflow (`deploy-ts-worker-invoice.yml`) will auto-deploy on merge. Or trigger manually:

```bash
gh workflow run deploy-ts-worker-invoice.yml -f environment=staging
```

After it completes, get the service URL:

```bash
gcloud run services describe invoice-worker-ts-staging \
  --region=us-central1 \
  --project=gen-lang-client-0217982473 \
  --format='value(status.url)'
```

## Step 2 — Set env vars on the new service

The service needs the same secrets/env as the Python worker. Copy them over:

```bash
PROJECT_ID=gen-lang-client-0217982473
REGION=us-central1

gcloud run services update invoice-worker-ts-staging \
  --region=$REGION --project=$PROJECT_ID \
  --set-env-vars "GCP_PROJECT_ID=$PROJECT_ID,GCS_BUCKET_NAME=invoice-intel-staging,PUBSUB_TOPIC=invoice-processing-staging,LOG_LEVEL=INFO,INVOICE_TEST_MODE=0" \
  --update-env-vars "OCR_SERVICE_URL=$(gcloud run services describe ocr-service-staging --region=$REGION --format='value(status.url)')" \
  --set-secrets "SUPABASE_URL=supabase-url-staging:latest,SUPABASE_SECRET_KEY=supabase-secret-key-staging:latest,GEMINI_API_KEY=gemini-api-key-staging:latest"
```

(Secret names may differ — check your existing Python service for the exact names: `gcloud run services describe invoice-worker-staging --region=$REGION --format=yaml | grep -A1 secretKeyRef`.)

## Step 3 — Grant Pub/Sub invoker on the new service

```bash
SERVICE_ACCOUNT="invoice-worker-stg@${PROJECT_ID}.iam.gserviceaccount.com"

gcloud run services add-iam-policy-binding invoice-worker-ts-staging \
  --region=$REGION --project=$PROJECT_ID \
  --member="serviceAccount:${SERVICE_ACCOUNT}" \
  --role="roles/run.invoker"
```

## Step 4 — Create Pub/Sub push subscription pointing at TS worker

```bash
TS_WORKER_URL=$(gcloud run services describe invoice-worker-ts-staging \
  --region=$REGION --project=$PROJECT_ID --format='value(status.url)')

gcloud pubsub subscriptions create invoice-processing-staging-push-ts \
  --project=$PROJECT_ID \
  --topic=invoice-processing-staging \
  --push-endpoint="${TS_WORKER_URL}/process" \
  --push-auth-service-account="${SERVICE_ACCOUNT}" \
  --ack-deadline=600 \
  --min-retry-delay=10s \
  --max-retry-delay=600s
```

## Step 5 — Cutover pattern

**Both subscriptions active (initial validation):**
Each Pub/Sub message is delivered to **both** subscriptions — both workers will process every invoice. This causes duplicates, so don't leave it like this.

**Recommended:** pause the Python subscription so only TS processes new messages:

```bash
# Pause Python subscription (it stops pulling/pushing; messages accumulate on topic)
gcloud pubsub subscriptions update invoice-processing-staging-push \
  --expiration-period=never \
  --project=$PROJECT_ID
# Redirect the Python subscription's push endpoint to a no-op (or simply delete it):
# gcloud pubsub subscriptions delete invoice-processing-staging-push --project=$PROJECT_ID
```

Actually simpler: **delete the Python subscription** and keep only the TS one. Messages land on the topic, TS subscribes, processes. If TS fails, re-create the Python subscription.

## Step 6 — Smoke test

Upload a PDF via the dashboard. Watch TS worker logs:

```bash
gcloud logging read \
  'resource.type=cloud_run_revision AND resource.labels.service_name="invoice-worker-ts-staging"' \
  --limit=50 --project=$PROJECT_ID --format='value(textPayload,jsonPayload.message)'
```

## Rollback

If TS worker misbehaves:

```bash
# Recreate Python subscription pointing at old service
PY_WORKER_URL=$(gcloud run services describe invoice-worker-staging \
  --region=$REGION --project=$PROJECT_ID --format='value(status.url)')
gcloud pubsub subscriptions create invoice-processing-staging-push \
  --project=$PROJECT_ID \
  --topic=invoice-processing-staging \
  --push-endpoint="${PY_WORKER_URL}/process" \
  --push-auth-service-account="invoice-worker-stg@${PROJECT_ID}.iam.gserviceaccount.com" \
  --ack-deadline=600

# Delete TS subscription so no dupes
gcloud pubsub subscriptions delete invoice-processing-staging-push-ts --project=$PROJECT_ID
```
