# Deploy TS worker + OCR sidecar to staging as one Cloud Run service

Staging runs the TypeScript worker and the Python OCR service as **two containers in one Cloud Run service**, sharing a network namespace so the worker calls OCR at `http://localhost:8081`. This eliminates the cross-service HTTPS hop and the cold-start cascade between two separately-scaled services.

Production still runs the two services separately until staging is validated.

## Topology

| Resource | Name |
| --- | --- |
| Cloud Run service | `invoice-worker-ts-staging` (two containers: `worker` + `ocr`) |
| Pub/Sub push subscription | `invoice-processing-staging-push-ts` |
| Cloud Run YAML | `deploy/cloudrun/invoice-worker-ts-staging.yaml` |
| Service account | `invoice-worker-stg@${PROJECT_ID}.iam.gserviceaccount.com` (shared by both containers) |

The standalone `ocr-service-staging` Cloud Run service stays deployed as a rollback target during validation; delete it once the sidecar has soaked.

## Deploy

The workflow `.github/workflows/deploy-ts-worker-invoice.yml` triggers on pushes to `feature/bun-hono-migration` touching `apps/worker-invoice/**`, `apps/ocr-service/**`, `packages/{invoice,shared}/**`, or the YAML manifest. It:

1. Builds both images tagged with the commit SHA.
2. Pushes them to Artifact Registry.
3. Substitutes image refs into `deploy/cloudrun/invoice-worker-ts-staging.yaml`.
4. Applies via `gcloud run services replace`.

Manual trigger:

```bash
gh workflow run deploy-ts-worker-invoice.yml -f environment=staging
```

## Service account permissions (one-time)

Multi-container Cloud Run services use a **single service account** for both containers. We use `invoice-worker-stg`. It needs the OCR service's permissions in addition to its own. Grant any missing:

```bash
PROJECT_ID=gen-lang-client-0217982473
SA="invoice-worker-stg@${PROJECT_ID}.iam.gserviceaccount.com"

# OCR needs Supabase access via Secret Manager — grant access to each OCR-side secret:
for SECRET in staging-ocr-supabase-bucket-name staging-llama-cloud-api-key; do
  gcloud secrets add-iam-policy-binding "$SECRET" \
    --member="serviceAccount:${SA}" \
    --role="roles/secretmanager.secretAccessor" \
    --project="$PROJECT_ID"
done
```

If the OCR container needs any other GCP APIs (Vision, Storage buckets outside the worker's set), mirror those role bindings from `ocr-service-stg` to `invoice-worker-stg` before deploy.

## Pub/Sub push subscription

Unchanged — still points at `invoice-worker-ts-staging`'s URL at `/process`. If not yet created:

```bash
SERVICE_ACCOUNT="invoice-worker-stg@${PROJECT_ID}.iam.gserviceaccount.com"
TS_WORKER_URL=$(gcloud run services describe invoice-worker-ts-staging \
  --region=us-central1 --project=$PROJECT_ID --format='value(status.url)')

gcloud pubsub subscriptions create invoice-processing-staging-push-ts \
  --project=$PROJECT_ID \
  --topic=invoice-processing-staging \
  --push-endpoint="${TS_WORKER_URL}/process" \
  --push-auth-service-account="${SERVICE_ACCOUNT}" \
  --ack-deadline=600 \
  --min-retry-delay=10s \
  --max-retry-delay=600s
```

## Smoke test

Upload a PDF via the dashboard and watch both container logs:

```bash
# Worker container
gcloud logging read \
  'resource.type=cloud_run_revision AND resource.labels.service_name="invoice-worker-ts-staging" AND labels."run.googleapis.com/container_name"="worker"' \
  --limit=50 --project=$PROJECT_ID --format='value(textPayload,jsonPayload.message)'

# OCR sidecar container
gcloud logging read \
  'resource.type=cloud_run_revision AND resource.labels.service_name="invoice-worker-ts-staging" AND labels."run.googleapis.com/container_name"="ocr"' \
  --limit=50 --project=$PROJECT_ID --format='value(textPayload,jsonPayload.message)'
```

You should see the worker log `ocr.parse_and_extract` hitting `http://localhost:8081/parse-and-extract` (no egress network hop).

## Rollback

If the sidecar misbehaves, repoint the Pub/Sub subscription at the old Python worker service (`invoice-worker-staging`):

```bash
PY_WORKER_URL=$(gcloud run services describe invoice-worker-staging \
  --region=us-central1 --project=$PROJECT_ID --format='value(status.url)')

gcloud pubsub subscriptions update invoice-processing-staging-push-ts \
  --push-endpoint="${PY_WORKER_URL}/process" \
  --project=$PROJECT_ID
```

The standalone `ocr-service-staging` must still be running for rollback to work — do not delete it until staging has validated the sidecar for at least a full soak period.

## Cost notes

- Combined instance is sized CPU=3 (1 worker + 2 OCR), Memory=6Gi (2+4). Both containers bill together while the instance is warm, and both scale together.
- Scale-to-zero still works — the whole instance goes cold as a unit.
- Removing the standalone `ocr-service-staging` saves that service's idle overhead (minor) and one container egress hop per invoice.
