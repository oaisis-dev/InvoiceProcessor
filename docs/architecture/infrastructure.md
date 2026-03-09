# Infrastructure & Deployment

## Overview

Invoice Intelligence runs entirely on **Google Cloud Platform (GCP)**, deployed as serverless containers on **Cloud Run**. All infrastructure is defined as code using **Terraform** (>= 1.5, Google provider ~> 5.0), with state stored in a GCS backend bucket. CI/CD is handled by **GitHub Actions** using **Workload Identity Federation** for keyless authentication to GCP.

| Concern | Technology |
|---------|-----------|
| Cloud Provider | Google Cloud Platform |
| Compute | Cloud Run (services + jobs) |
| Container Registry | Artifact Registry |
| IaC | Terraform (HCL) |
| State Backend | GCS (`invoice-intel-tf-state`) |
| CI/CD | GitHub Actions |
| GCP Auth (CI) | Workload Identity Federation (OIDC) |
| Secrets | GCP Secret Manager |
| Scheduling | Cloud Scheduler |
| Messaging | Cloud Pub/Sub |
| Storage | Google Cloud Storage |

**GCP Project:** `gen-lang-client-0217982473`
**Region:** `us-central1` (all resources)

**Source files:**
- Terraform: `/infra/*.tf`
- Workflows: `/.github/workflows/*.yml`
- Dockerfiles: `/workers/Dockerfile`, `/workers/Dockerfile.email-intake`, `/frontend/Dockerfile`

---

## Architecture Diagram

```
                        ┌─────────────────────────────────────────────────────────┐
                        │                    GitHub Actions                        │
                        │  ci.yml / deploy-frontend.yml / deploy-workers.yml       │
                        │                                                         │
                        │  Workload Identity Federation (OIDC)                    │
                        │  SA: github-deployer@<project>.iam.gserviceaccount.com  │
                        └──────────────┬──────────────────────────────────────────┘
                                       │ push images / deploy
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────────┐
│                          Google Cloud Platform (us-central1)                      │
│                                                                                  │
│  ┌─────────────────────────────────────┐                                        │
│  │       Artifact Registry              │                                        │
│  │   invoice-intelligence               │                                        │
│  │                                     │                                        │
│  │   invoice-frontend:latest            │                                        │
│  │   invoice-worker:latest              │                                        │
│  │   email-intake:latest                │                                        │
│  │   (keeps 10 most recent versions)    │                                        │
│  └─────────────────────────────────────┘                                        │
│                                                                                  │
│  ┌──────────────────────┐  ┌──────────────────────┐  ┌───────────────────────┐  │
│  │  Cloud Run Service   │  │  Cloud Run Service   │  │  Cloud Run Job        │  │
│  │  invoice-frontend    │  │  invoice-worker      │  │  email-intake         │  │
│  │                      │  │                      │  │                       │  │
│  │  SA: invoice-frontend│  │  SA: invoice-worker  │  │  SA: invoice-worker   │  │
│  │  0-3 instances       │  │  0-5 instances       │  │  Cron: */5 * * * *   │  │
│  │  1 CPU / 1Gi RAM     │  │  1 CPU / 2Gi RAM     │  │  1 CPU / 1Gi RAM     │  │
│  │  Timeout: 60s        │  │  Timeout: 900s       │  │  Timeout: 300s       │  │
│  │  Public (allUsers)   │  │  Pub/Sub push only   │  │  Scheduler trigger   │  │
│  └─────────┬────────────┘  └──────────┬───────────┘  └──────────┬────────────┘  │
│            │                          ▲                          │               │
│            │                          │ push POST /process       │               │
│            │                ┌─────────┴───────────┐             │               │
│            │                │   Cloud Pub/Sub      │             │               │
│            ├───publish──────▶  invoice-processing  ◀──publish───┘               │
│            │                │  -beta               │                             │
│            │                │  Retention: 24h      │                             │
│            │                │  Ack deadline: 600s  │                             │
│            │                │  Retry: 10s-600s     │                             │
│            │                └─────────────────────┘                              │
│            │                                                                     │
│            │                ┌─────────────────────┐                              │
│            ├───upload───────▶  Cloud Storage (GCS) ◀──upload────┘               │
│            │                │  Bucket: invoices    │                             │
│            │                └─────────────────────┘                              │
│            │                                                                     │
│            │                ┌─────────────────────┐                              │
│            │                │  Secret Manager      │                             │
│            │                │  9 secrets managed   │                             │
│            │                │  by Terraform         │                             │
│            │                └─────────────────────┘                              │
│            │                                                                     │
│            │                ┌─────────────────────┐                              │
│            └──────────────▶│  Cloud Scheduler     │                              │
│                             │  email-intake-trigger│                              │
│                             │  Every 5 min (ET)   │                              │
│                             └─────────────────────┘                              │
└──────────────────────────────────────────────────────────────────────────────────┘
                        │                          │
                        ▼                          ▼
              ┌──────────────────┐      ┌──────────────────┐
              │   Supabase       │      │   External APIs   │
              │   (PostgreSQL)   │      │                  │
              │   Hosted         │      │   Gemini 2.5     │
              │   RLS enforced   │      │   Vision API     │
              │                  │      │   Clerk          │
              │   Not managed    │      │   Gmail IMAP     │
              │   by Terraform   │      │                  │
              └──────────────────┘      └──────────────────┘
```

---

## Terraform Modules

All Terraform configuration lives in `/infra/`. There are no nested modules; all resources are defined at the root level.

### Provider & Backend (`main.tf`)

```hcl
terraform {
  required_version = ">= 1.5"
  required_providers {
    google      = { source = "hashicorp/google",      version = "~> 5.0" }
    google-beta = { source = "hashicorp/google-beta",  version = "~> 5.0" }
  }
  backend "gcs" {
    bucket = "invoice-intel-tf-state"
    prefix = "terraform/state"
  }
}
```

The `google-beta` provider is required for Workload Identity Federation resources.

**GCP APIs enabled** (via `google_project_service`):
- `run.googleapis.com` -- Cloud Run
- `artifactregistry.googleapis.com` -- Container Registry
- `pubsub.googleapis.com` -- Pub/Sub
- `storage.googleapis.com` -- GCS
- `vision.googleapis.com` -- OCR
- `secretmanager.googleapis.com` -- Secrets
- `cloudscheduler.googleapis.com` -- Cron triggers
- `iam.googleapis.com` -- IAM
- `iamcredentials.googleapis.com` -- Workload Identity

All APIs use `disable_on_destroy = false` to prevent accidental disruption.

### Resource Summary

| File | Resources | Purpose |
|------|-----------|---------|
| `main.tf` | Provider config, API enablement | Foundation |
| `cloud_run.tf` | `google_cloud_run_v2_service.worker` | Processing worker service |
| `cloud_run_frontend.tf` | `google_cloud_run_v2_service.frontend` | Next.js frontend service |
| `cloud_run_job.tf` | `google_cloud_run_v2_job.email_intake` | Email intake cron job |
| `pubsub.tf` | Topic + push subscription | Async invoice processing queue |
| `artifact_registry.tf` | Docker repository | Container image storage |
| `secrets.tf` | 9 Secret Manager secrets | Sensitive config values |
| `scheduler.tf` | Cloud Scheduler job | Email intake trigger (every 5 min) |
| `iam.tf` | Service accounts, roles, WIF pool | Identity and access management |
| `variables.tf` | Input variables | Parameterization |
| `outputs.tf` | Output values | URLs, names, SAs for CI/CD |

---

## Cloud Run Services

### Frontend Service (`invoice-frontend`)

**File:** `/infra/cloud_run_frontend.tf`

| Setting | Value |
|---------|-------|
| Image | `invoice-frontend:latest` |
| Service Account | `invoice-frontend@<project>.iam.gserviceaccount.com` |
| Min instances | 0 (scales to zero) |
| Max instances | 3 |
| CPU | 1 vCPU |
| Memory | 1 Gi |
| Timeout | 60s |
| Port | 8080 |
| Access | Public (`allUsers` has `roles/run.invoker`) |

**Environment variables (plain):**
- `GCP_PROJECT_ID`, `GCS_BUCKET_NAME`, `PUBSUB_TOPIC` -- GCP resource references
- `NODE_ENV=production`
- `HOSTNAME=0.0.0.0` -- Required for Next.js standalone to accept external connections on Cloud Run
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `NEXT_PUBLIC_CLERK_DOMAIN` -- Clerk config (non-sensitive, embedded in client JS)

**Environment variables (from Secret Manager):**
- `CLERK_SECRET_KEY`
- `CLERK_WEBHOOK_SECRET_PROD`
- `CLERK_WEBHOOK_SIGNING_SECRET_DEV`
- `SUPABASE_SERVICE_ROLE_KEY`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

The frontend is publicly accessible because Clerk handles authentication at the application layer. Cloud Run IAM is set to `allUsers` so browsers can reach the service.

### Processing Worker (`invoice-worker`)

**File:** `/infra/cloud_run.tf`

| Setting | Value |
|---------|-------|
| Image | `invoice-worker:latest` |
| Service Account | `invoice-worker@<project>.iam.gserviceaccount.com` |
| Min instances | 0 (scales to zero) |
| Max instances | 5 |
| CPU | 1 vCPU |
| Memory | 2 Gi |
| Timeout | 900s (15 min) |
| Port | 8080 |
| Access | Pub/Sub push only (OIDC-authenticated) |

Higher memory (2 Gi vs 1 Gi) because the worker runs PDF parsing (PyMuPDF), OCR results, and Gemini LLM calls concurrently. The 15-minute timeout accommodates the full 8-step pipeline.

**Environment variables (plain):**
- `GCP_PROJECT_ID`, `GCS_BUCKET_NAME`, `PUBSUB_TOPIC`
- `LOG_LEVEL=INFO`
- `INVOICE_TEST_MODE=0`

**Environment variables (from Secret Manager):**
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GEMINI_API_KEY`

### Email Intake Job (`email-intake`)

**File:** `/infra/cloud_run_job.tf`

| Setting | Value |
|---------|-------|
| Image | `email-intake:latest` |
| Service Account | `invoice-worker@<project>.iam.gserviceaccount.com` |
| CPU | 1 vCPU |
| Memory | 1 Gi |
| Timeout | 300s (5 min) |
| Trigger | Cloud Scheduler, every 5 minutes |

This is a Cloud Run **Job** (not a service). It runs to completion and exits, triggered by Cloud Scheduler. It reuses the `invoice-worker` service account because it needs the same GCS, Pub/Sub, and Supabase access.

**Environment variables (plain):**
- `GCP_PROJECT_ID`, `GCS_BUCKET_NAME`, `PUBSUB_TOPIC`
- `EMAIL_INTAKE_ORG_ID` -- target organization UUID
- `EMAIL_SUBJECT_FILTER=Invoice Upload` -- IMAP search filter
- `EMAIL_LOOKBACK_DAYS=3`
- `LOG_LEVEL=INFO`

**Environment variables (from Secret Manager):**
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- `GEMINI_API_KEY`
- `EMAIL_USER`, `EMAIL_PASS` -- IMAP credentials

### Cloud Scheduler (`email-intake-trigger`)

**File:** `/infra/scheduler.tf`

```hcl
resource "google_cloud_scheduler_job" "email_intake" {
  name     = "email-intake-trigger"
  schedule = "*/5 * * * *"           # Every 5 minutes
  time_zone = "America/New_York"

  http_target {
    http_method = "POST"
    uri         = "https://<region>-run.googleapis.com/.../jobs/email-intake:run"
    oauth_token {
      service_account_email = google_service_account.worker.email
    }
  }
}
```

The scheduler calls the Cloud Run Jobs API to execute the email intake job. It authenticates using the worker service account's OAuth token.

---

## CI/CD Pipeline

Three GitHub Actions workflows handle testing and deployment.

### 1. CI (`ci.yml`)

**File:** `/.github/workflows/ci.yml`

**Triggers:** Push to `main`, pull requests to `main`.

Runs two parallel jobs:

| Job | Runtime | Steps |
|-----|---------|-------|
| `frontend` | Node.js 22 | `npm ci` -> lint -> type check (`tsc --noEmit`) -> unit tests -> build -> performance budget |
| `workers` | Python 3.12 | `pip install` -> ruff lint -> mypy type check -> pytest |

This workflow does **not** deploy. It provides the quality gate for all PRs.

**Build environment notes:** The frontend build requires `NEXT_PUBLIC_*` variables at build time (they are inlined into client JS). In CI, placeholder values are used:
```yaml
env:
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: pk_test_Y2xlcmsuZXhhbXBsZS5jb20k
  NEXT_PUBLIC_SUPABASE_URL: https://placeholder.supabase.co
  NEXT_PUBLIC_SUPABASE_ANON_KEY: placeholder
```

### 2. Deploy Frontend (`deploy-frontend.yml`)

**File:** `/.github/workflows/deploy-frontend.yml`

**Triggers:** Push to `main` (path: `frontend/**`), manual dispatch (`workflow_dispatch`).

| Job | Purpose |
|-----|---------|
| `test` | Lint, type check, build (with real secrets from GitHub Secrets) |
| `deploy` | Authenticate to GCP, build Docker image, push to Artifact Registry, deploy to Cloud Run |

**Deploy steps (sequential):**
1. Checkout code
2. Authenticate to GCP via Workload Identity Federation
3. Set up Cloud SDK (`gcloud`)
4. Configure Docker for Artifact Registry (`gcloud auth configure-docker`)
5. Build frontend image with `--build-arg` for `NEXT_PUBLIC_*` secrets
6. Push image (tagged with `${{ github.sha }}` and `latest`)
7. Deploy to Cloud Run via `google-github-actions/deploy-cloudrun@v2`

**Image tagging:** Every build produces two tags:
- `invoice-frontend:<commit-sha>` -- immutable, for traceability
- `invoice-frontend:latest` -- mutable, used by Terraform default

### 3. Deploy Workers (`deploy-workers.yml`)

**File:** `/.github/workflows/deploy-workers.yml`

**Triggers:** Push to `main` (path: `workers/**`).

| Job | Purpose |
|-----|---------|
| `test` | Lint (ruff), type check (mypy), pytest |
| `deploy` | Build and deploy both worker images |

**Deploy steps (sequential):**
1. Checkout, authenticate, configure Docker (same as frontend)
2. Build processing worker image (`Dockerfile`)
3. Push processing worker image
4. Build email intake image (`Dockerfile.email-intake`)
5. Push email intake image
6. Deploy processing worker to Cloud Run service
7. Update email intake Cloud Run job (`gcloud run jobs update`)

Note: The email intake job is updated via `gcloud run jobs update` rather than the `deploy-cloudrun` action because it is a **job**, not a **service**.

### Required GitHub Secrets

| Secret | Used By | Purpose |
|--------|---------|---------|
| `WIF_PROVIDER` | All deploy workflows | Workload Identity Federation provider resource name |
| `WIF_SERVICE_ACCOUNT` | All deploy workflows | `github-deployer@<project>.iam.gserviceaccount.com` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Frontend deploy | Clerk publishable key (build arg) |
| `NEXT_PUBLIC_CLERK_DOMAIN` | Frontend deploy | Clerk domain (build arg) |
| `NEXT_PUBLIC_SUPABASE_URL` | Frontend deploy | Supabase project URL (build arg) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Frontend deploy | Supabase anon key (build arg) |

---

## Docker Configuration

### Processing Worker (`/workers/Dockerfile`)

```dockerfile
FROM python:3.12-slim

WORKDIR /app

# System deps for PyMuPDF (PDF parsing)
RUN apt-get update && \
    apt-get install -y --no-install-recommends libmupdf-dev && \
    rm -rf /var/lib/apt/lists/*

COPY requirements-prod.txt .
RUN pip install --no-cache-dir -r requirements-prod.txt

COPY src/ src/

ENV PYTHONPATH=/app
ENV PORT=8080

EXPOSE 8080

CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8080"]
```

**Key details:**
- Single-stage build (Python images don't benefit much from multi-stage)
- `python:3.12-slim` base for smaller image size
- `libmupdf-dev` required for PyMuPDF PDF rotation/parsing
- Uses `requirements-prod.txt` (separate from dev requirements) to minimize image size
- Runs Uvicorn ASGI server for the FastAPI app
- `--no-cache-dir` prevents pip cache from inflating the image

### Email Intake (`/workers/Dockerfile.email-intake`)

```dockerfile
FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && \
    apt-get install -y --no-install-recommends libmupdf-dev && \
    rm -rf /var/lib/apt/lists/*

COPY requirements-prod.txt .
RUN pip install --no-cache-dir -r requirements-prod.txt

COPY src/ src/

ENV PYTHONPATH=/app

CMD ["python", "-m", "src.email_intake"]
```

Nearly identical to the worker Dockerfile, but:
- No `PORT`/`EXPOSE` -- runs as a job, not a server
- Entrypoint is `python -m src.email_intake` -- runs to completion and exits
- Shares the same `requirements-prod.txt` and `src/` code

### Frontend (`/frontend/Dockerfile`)

```dockerfile
FROM node:22-alpine AS base

# Stage 1: Install dependencies
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Stage 2: Build the application
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_CLERK_DOMAIN
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY

ENV NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_CLERK_DOMAIN=$NEXT_PUBLIC_CLERK_DOMAIN
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY

RUN npm run build

# Stage 3: Production runner
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 8080
CMD ["node", "server.js"]
```

**Three-stage build for optimization:**

| Stage | Purpose | What it produces |
|-------|---------|-----------------|
| `deps` | Install npm dependencies | `node_modules/` |
| `builder` | Compile Next.js with inlined `NEXT_PUBLIC_*` vars | `.next/standalone/`, `.next/static/`, `public/` |
| `runner` | Minimal production image | Only standalone server + static assets |

**Key details:**
- `node:22-alpine` base for minimal image size
- `NEXT_PUBLIC_*` variables are passed as `ARG` and set as `ENV` during the build stage because Next.js inlines them into client-side JavaScript at build time
- `HOSTNAME=0.0.0.0` is required because Next.js standalone defaults to `localhost`, which rejects external connections in Cloud Run
- Runs as non-root user `nextjs` (UID 1001)
- Uses Next.js standalone output mode -- only the minimal server and required dependencies are included in the final image

---

## Environment Management

### Environments

The current deployment targets a single environment (`beta`). The Terraform variable `environment` controls environment-specific naming:

| Variable | Default | Controls |
|----------|---------|----------|
| `environment` | `beta` | Resource naming suffix |
| `gcs_bucket_name` | `invoices_beta` | GCS bucket name |
| `pubsub_topic_name` | `invoice-processing-beta` | Pub/Sub topic name |

To add a production environment, create a separate `terraform.tfvars` file (e.g., `terraform.prod.tfvars`) with production values and apply with `terraform apply -var-file=terraform.prod.tfvars`. Alternatively, use Terraform workspaces.

### Environment Variables

Environment variables are managed at three levels:

| Level | Mechanism | Examples |
|-------|-----------|---------|
| **Plain (non-sensitive)** | Inline in Terraform `env {}` blocks | `GCP_PROJECT_ID`, `LOG_LEVEL`, `NODE_ENV` |
| **Sensitive (runtime)** | GCP Secret Manager, referenced via `value_source.secret_key_ref` | `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY` |
| **Build-time (frontend)** | Docker `--build-arg`, from GitHub Secrets | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` |

### Secret Management

**Terraform-managed secrets** (`/infra/secrets.tf`):

| Secret ID | Used By | Description |
|-----------|---------|-------------|
| `supabase-url` | Worker, Frontend, Email Intake | Supabase project URL |
| `supabase-service-role-key` | Worker, Frontend, Email Intake | Supabase admin key |
| `supabase-anon-key` | Frontend | Supabase anonymous key |
| `gemini-api-key` | Worker, Email Intake | Gemini LLM API key |
| `email-user` | Email Intake | IMAP email address |
| `email-pass` | Email Intake | IMAP password / app password |
| `clerk-secret-key` | Frontend | Clerk server-side key |
| `clerk-webhook-secret-prod` | Frontend | Clerk webhook signing (production) |
| `clerk-webhook-secret-dev` | Frontend | Clerk webhook signing (development) |

Secret values are passed to Terraform via `terraform.tfvars` (gitignored) and stored in GCP Secret Manager. Cloud Run services reference secrets by `secret_id` and `version: "latest"`.

**Security rules:**
- `terraform.tfvars` is in `.gitignore` -- never committed
- `*.tfstate` files are in `.gitignore` -- state is in the GCS backend only
- All sensitive Terraform variables have `sensitive = true`
- Only the `terraform.tfvars.example` template is committed

### Worker Configuration (`/workers/src/config.py`)

The workers use Pydantic `BaseSettings` for typed, validated configuration:

```python
class Settings(BaseSettings):
    # Supabase
    supabase_url: str
    supabase_service_role_key: str

    # Google Cloud
    gcp_project_id: str = ""
    gcs_bucket_name: str = ""
    pubsub_topic: str = "invoice-processing"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    # Email intake
    email_user: str = ""
    email_pass: str = ""
    imap_server: str = "imap.gmail.com"
    email_subject_filter: str = "Invoice Upload"
    email_lookback_days: int = 3
    email_intake_org_id: str = ""
    email_intake_dedupe_window_hours: int = 72

    # Resilience
    adapter_max_retries: int = 3
    timeout_gemini: float = 90.0
    timeout_vision_ocr: float = 120.0
    timeout_gcs: float = 30.0
    timeout_supabase: float = 30.0
    timeout_step: float = 300.0
    stale_lock_minutes: int = 15
```

Pydantic automatically reads from environment variables (case-insensitive). In local development, it reads from a `.env` file. In Cloud Run, environment variables are injected by the container configuration.

---

## Workload Identity Federation

GitHub Actions authenticates to GCP without long-lived service account keys. Instead, it uses **Workload Identity Federation (WIF)** -- an OIDC-based trust relationship.

### How It Works

```
GitHub Actions Runner
        │
        │ 1. Request OIDC token from GitHub
        ▼
GitHub OIDC Provider (token.actions.githubusercontent.com)
        │
        │ 2. Present OIDC token to GCP
        ▼
GCP Workload Identity Pool ("github-actions")
        │
        │ 3. Validate token, check attribute_condition
        │    (assertion.repository == "owner/invoice-intelligence")
        ▼
GCP Workload Identity Pool Provider ("github")
        │
        │ 4. Exchange for short-lived SA credentials
        ▼
Service Account: github-deployer@<project>.iam.gserviceaccount.com
```

### Terraform Resources (`/infra/iam.tf`)

| Resource | Purpose |
|----------|---------|
| `google_iam_workload_identity_pool.github` | Identity pool for GitHub Actions |
| `google_iam_workload_identity_pool_provider.github` | OIDC provider within the pool |
| `google_service_account.github_deployer` | SA that GitHub Actions impersonates |
| `google_service_account_iam_member.github_wif` | Binds WIF pool to the deployer SA |

### Attribute Mapping

```hcl
attribute_mapping = {
  "google.subject"       = "assertion.sub"
  "attribute.actor"      = "assertion.actor"
  "attribute.repository" = "assertion.repository"
}
attribute_condition = "assertion.repository == \"${var.github_repo}\""
```

Only the configured repository can authenticate. The `attribute_condition` prevents any other GitHub repository from impersonating the deployer SA.

### Deployer SA Permissions

| Role | Scope | Purpose |
|------|-------|---------|
| `roles/run.admin` | Project | Deploy Cloud Run services and jobs |
| `roles/artifactregistry.writer` | Project | Push Docker images |
| `roles/iam.serviceAccountUser` on `invoice-worker` | SA | Attach worker SA to deployed services |
| `roles/iam.serviceAccountUser` on `invoice-frontend` | SA | Attach frontend SA to deployed services |

### GitHub Actions Usage

```yaml
permissions:
  contents: read
  id-token: write  # Required for WIF

steps:
  - uses: google-github-actions/auth@v2
    with:
      workload_identity_provider: ${{ secrets.WIF_PROVIDER }}
      service_account: ${{ secrets.WIF_SERVICE_ACCOUNT }}
```

The `id-token: write` permission is required for the runner to request an OIDC token from GitHub.

---

## IAM Architecture

### Service Accounts

| Service Account | Used By | Roles |
|----------------|---------|-------|
| `invoice-worker` | Processing worker, email intake job, Cloud Scheduler | `storage.objectAdmin`, `pubsub.publisher`, `secretmanager.secretAccessor`, `run.invoker` |
| `invoice-frontend` | Frontend service | `storage.objectAdmin`, `pubsub.publisher`, `secretmanager.secretAccessor` |
| `github-deployer` | GitHub Actions CI/CD | `run.admin`, `artifactregistry.writer`, `iam.serviceAccountUser` (on worker + frontend SAs) |

### Pub/Sub Push Authentication

The Pub/Sub push subscription uses OIDC to authenticate requests to the Cloud Run worker:

```hcl
push_config {
  push_endpoint = "${google_cloud_run_v2_service.worker.uri}/process"
  oidc_token {
    service_account_email = google_service_account.worker.email
  }
}
```

Cloud Run validates the OIDC token before accepting the push request. The worker SA has `roles/run.invoker` to authorize this.

---

## Pub/Sub Configuration

**File:** `/infra/pubsub.tf`

### Topic: `invoice-processing-beta`

| Setting | Value | Rationale |
|---------|-------|-----------|
| Message retention | 24 hours | Messages survive transient worker failures |

### Subscription: `invoice-processing-beta-push`

| Setting | Value | Rationale |
|---------|-------|-----------|
| Type | Push | Cloud Run scales automatically on incoming messages |
| Push endpoint | `<worker_url>/process` | FastAPI POST endpoint on the worker |
| Ack deadline | 600s (10 min) | Matches typical pipeline processing time |
| Retry backoff | 10s min, 600s max | Exponential backoff for transient failures |
| Expiration | Never | Subscription persists indefinitely |

---

## Artifact Registry

**File:** `/infra/artifact_registry.tf`

| Setting | Value |
|---------|-------|
| Repository ID | `invoice-intelligence` |
| Format | Docker |
| Location | `us-central1` |
| Cleanup policy | Keep 10 most recent versions per image |

The cleanup policy automatically garbage-collects old image versions, preventing unbounded storage growth.

**Full image paths:**
```
us-central1-docker.pkg.dev/gen-lang-client-0217982473/invoice-intelligence/invoice-frontend
us-central1-docker.pkg.dev/gen-lang-client-0217982473/invoice-intelligence/invoice-worker
us-central1-docker.pkg.dev/gen-lang-client-0217982473/invoice-intelligence/email-intake
```

---

## Monitoring & Logging

### Cloud Logging

All Cloud Run services and jobs automatically emit logs to **Cloud Logging** (formerly Stackdriver). Structured logs from the Python workers (using `LOG_LEVEL=INFO`) appear in the Cloud Console under the respective service/job.

**Log filters for each service:**
```
resource.type="cloud_run_revision"
resource.labels.service_name="invoice-worker"
```
```
resource.type="cloud_run_revision"
resource.labels.service_name="invoice-frontend"
```
```
resource.type="cloud_run_job"
resource.labels.job_name="email-intake"
```

### Health Monitoring

| Component | Health Signal | How to Check |
|-----------|--------------|--------------|
| Frontend | HTTP 200 on Cloud Run URL | Cloud Run console, uptime checks |
| Worker | Pub/Sub subscription backlog | Pub/Sub metrics in Cloud Console |
| Email Intake | Scheduler execution history | Cloud Scheduler console, Cloud Run job executions |
| Pub/Sub | Undelivered message count | `pubsub.googleapis.com/subscription/num_undelivered_messages` |

### Error Reporting

Cloud Run automatically reports errors to **Cloud Error Reporting** when:
- A container returns HTTP 5xx
- A container crashes (non-zero exit code)
- A Cloud Run Job fails

### Key Metrics to Monitor

| Metric | Source | Alert Threshold |
|--------|--------|----------------|
| Worker request latency | Cloud Run metrics | > 300s (pipeline timeout risk) |
| Pub/Sub unacked messages | Pub/Sub metrics | > 50 (processing backlog) |
| Email intake job failures | Cloud Scheduler metrics | Any failure |
| Container instance count | Cloud Run metrics | Sustained max (scaling limit) |
| Secret access errors | Secret Manager audit logs | Any error |

---

## Deployment Process

### How a Change Gets from PR to Production

```
Developer pushes branch
        │
        ▼
┌─────────────────────────┐
│ Pull Request created     │
│ against main             │
└────────────┬────────────┘
             │
             ▼
┌─────────────────────────┐
│ CI workflow (ci.yml)     │
│                         │
│ Frontend: lint, types,   │
│   test, build, perf     │
│ Workers: lint, types,    │
│   pytest                │
└────────────┬────────────┘
             │ all checks pass
             ▼
┌─────────────────────────┐
│ PR merged to main        │
└────────────┬────────────┘
             │
             ├──── frontend/** changed? ──── deploy-frontend.yml
             │                                    │
             │                                    ├─ test (lint, types, build)
             │                                    ├─ auth to GCP (WIF)
             │                                    ├─ docker build (3-stage)
             │                                    ├─ push to Artifact Registry
             │                                    └─ deploy to Cloud Run
             │
             └──── workers/** changed? ──── deploy-workers.yml
                                              │
                                              ├─ test (ruff, mypy, pytest)
                                              ├─ auth to GCP (WIF)
                                              ├─ docker build (worker)
                                              ├─ push worker image
                                              ├─ docker build (email-intake)
                                              ├─ push email-intake image
                                              ├─ deploy worker to Cloud Run
                                              └─ update email-intake job
```

**Path-based triggers** ensure that only the affected service is redeployed. A frontend-only change does not rebuild or redeploy workers, and vice versa.

### Manual Deployment

The frontend deploy workflow supports `workflow_dispatch` for manual triggering from the GitHub Actions UI. This is useful for:
- Redeploying after a secret rotation (no code change)
- Emergency rollbacks (re-run a previous workflow)
- Testing deploy pipeline changes

### Rollback

Cloud Run maintains revision history. To roll back:

```bash
# List revisions
gcloud run revisions list --service=invoice-frontend --region=us-central1

# Route traffic to a previous revision
gcloud run services update-traffic invoice-frontend \
  --to-revisions=invoice-frontend-<revision>=100 \
  --region=us-central1
```

### Infrastructure Changes

Terraform changes are applied manually (not via CI/CD):

```bash
cd infra/
terraform plan -var-file=terraform.tfvars
terraform apply -var-file=terraform.tfvars
```

The Terraform state is stored in the GCS backend (`invoice-intel-tf-state`), so any team member with access to the GCP project can apply changes. There is no Terraform CI/CD pipeline -- infrastructure changes are intentionally gated on human review.

---

## Key Design Decisions

### 1. Serverless-first (Cloud Run)

All compute runs on Cloud Run with scale-to-zero. No always-on VMs, no Kubernetes cluster management. This keeps costs near-zero when idle and scales automatically under load.

**Trade-off:** Cold starts add 2-5s latency on the first request after scale-to-zero. Acceptable because invoice processing is not latency-sensitive.

### 2. Push-based Pub/Sub (not pull)

The Pub/Sub subscription uses push delivery to the Cloud Run worker endpoint. This allows Cloud Run to auto-scale based on incoming messages without a long-running pull consumer.

**Trade-off:** Push subscriptions have a maximum ack deadline of 600s. The worker timeout is 900s, but the ack deadline is 600s. If processing exceeds 600s, Pub/Sub will redeliver the message. The pipeline is idempotent, so redelivery is safe.

### 3. Workload Identity Federation (no service account keys)

GitHub Actions authenticates to GCP via OIDC tokens, not long-lived JSON key files. This eliminates key rotation, key leakage risk, and secret sprawl.

**Trade-off:** More complex initial setup (WIF pool + provider). One-time cost, permanent security benefit.

### 4. Separate service accounts per service

The frontend and worker have distinct service accounts with only the permissions they need. The deployer SA is separate and only used by CI/CD.

**Rationale:** Least privilege. A compromise of the frontend cannot escalate to email credentials or Gemini API access beyond what the frontend SA has.

### 5. Secret Manager over environment variables

Sensitive values are stored in GCP Secret Manager and mounted at runtime, not baked into container images or Terraform state.

**Trade-off:** Slightly more complex Terraform (secret resources + IAM bindings). But secrets are audited, versioned, and never appear in `terraform plan` output.

### 6. Single Artifact Registry repository

All three images (frontend, worker, email-intake) share one Artifact Registry repository (`invoice-intelligence`). This simplifies permissions and cleanup policies.

### 7. Path-based deploy triggers

Deploy workflows only trigger when their respective directory changes (`frontend/**` or `workers/**`). This prevents unnecessary deploys and keeps deployment times fast.

### 8. Email intake as a Cloud Run Job (not a service)

The email intake runs on a schedule and exits. Cloud Run Jobs are the correct primitive for this -- they don't need to listen on a port, they run to completion, and Cloud Scheduler triggers them.

### 9. Terraform state in GCS (not local)

State is stored in a GCS bucket with the `terraform/state` prefix. This enables team collaboration and prevents state file conflicts.

### 10. Frontend publicly accessible at Cloud Run level

The frontend Cloud Run service allows `allUsers` as invoker. Authentication is handled by Clerk at the application layer, not at the infrastructure layer. This is standard for web applications where the auth provider (Clerk) manages sessions and JWTs.

---

## Terraform Outputs

Available after `terraform apply`, useful for CI/CD configuration and debugging:

| Output | Description |
|--------|-------------|
| `worker_url` | Cloud Run processing worker URL |
| `worker_service_account` | Worker SA email |
| `frontend_url` | Cloud Run frontend URL |
| `frontend_service_account` | Frontend SA email |
| `artifact_registry` | Full Artifact Registry path |
| `pubsub_topic` | Pub/Sub topic name |
| `pubsub_subscription` | Pub/Sub push subscription name |
| `email_intake_job` | Cloud Run Job name |
| `scheduler_job` | Cloud Scheduler job name |

---

## File Reference

| File | Path | Description |
|------|------|-------------|
| Terraform root | `/infra/main.tf` | Providers, backend, API enablement |
| Worker service | `/infra/cloud_run.tf` | Processing worker Cloud Run config |
| Frontend service | `/infra/cloud_run_frontend.tf` | Next.js frontend Cloud Run config |
| Email intake job | `/infra/cloud_run_job.tf` | Email intake Cloud Run Job config |
| IAM | `/infra/iam.tf` | Service accounts, WIF, role bindings |
| Pub/Sub | `/infra/pubsub.tf` | Topic and push subscription |
| Secrets | `/infra/secrets.tf` | Secret Manager resources |
| Scheduler | `/infra/scheduler.tf` | Cloud Scheduler job for email intake |
| Artifact Registry | `/infra/artifact_registry.tf` | Docker image repository |
| Variables | `/infra/variables.tf` | All input variables |
| Outputs | `/infra/outputs.tf` | All output values |
| Tfvars template | `/infra/terraform.tfvars.example` | Example variable values |
| CI workflow | `/.github/workflows/ci.yml` | PR quality gate |
| Frontend deploy | `/.github/workflows/deploy-frontend.yml` | Frontend CD pipeline |
| Workers deploy | `/.github/workflows/deploy-workers.yml` | Workers CD pipeline |
| Worker Dockerfile | `/workers/Dockerfile` | Processing worker image |
| Email Dockerfile | `/workers/Dockerfile.email-intake` | Email intake image |
| Frontend Dockerfile | `/frontend/Dockerfile` | Next.js frontend image (3-stage) |
| Worker config | `/workers/src/config.py` | Pydantic settings (env vars) |
| Worker env template | `/workers/.env.example` | Worker environment template |
| Frontend env template | `/frontend/.env.example` | Frontend environment template |
