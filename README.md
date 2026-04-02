# Invoice Intelligence

AI-powered invoice processing platform for the restaurant industry. Eliminates manual data entry by reading, extracting, classifying, and routing invoice data into accounting workflows.

Built by [OAISIS](https://openoaisis.com).

## Architecture

```
                          +-----------------+
                          |  Frontend Client |  Next.js (Cloud Run)
                          |  invoice.openoaisis.com
                          +--------+--------+
                                   |
                  +----------------+----------------+
                  |                                 |
          +-------v--------+              +---------v-------+
          |  Backend API   |              |  Frontend Admin  |
          |  FastAPI        |              |  Next.js          |
          |  (Cloud Run)   |              |  (Cloud Run)     |
          +----------------+              +-----------------+
                  |
     +------------+------------+
     |            |            |
+----v----+ +----v----+ +-----v-----+
|  GCS    | | Supabase| | Pub/Sub   |
| (PDFs)  | | (Postgres)| | (events) |
+---------+ +---------+ +-----+-----+
                               |
              +----------------+----------------+
              |                                 |
    +---------v----------+           +----------v---------+
    | Invoice Processor  |           | Email Intake       |
    | FastAPI (Cloud Run)|           | Cloud Run Job      |
    | Pub/Sub push       |           | cron (5 min)       |
    +--------------------+           +--------------------+
              |
    +---------v----------+
    | Dispatcher         |
    | FastAPI (Cloud Run)|
    | notifications      |
    +--------------------+
```

### Services

| Service | Path | Runtime | Description |
|---------|------|---------|-------------|
| **Frontend Client** | `frontend/client/` | Next.js 16 / Cloud Run | Dashboard, upload, review, settings, notifications |
| **Frontend Admin** | `frontend/admin/` | Next.js 16 / Cloud Run | Platform admin dashboard |
| **Backend API** | `backend/api/` | FastAPI / Cloud Run | Org config, normalization, recommendations, admin |
| **Invoice Processor** | `backend/worker-invoice-processor/` | FastAPI / Cloud Run | Pub/Sub-triggered pipeline: rotate PDF, OCR (Vision), extract (Gemini), duplicate check, validate, classify, normalize |
| **Email Intake** | `backend/worker-email-intake/` | Cloud Run Job | Polls email accounts (Gmail API, Microsoft Graph, IMAP), extracts PDF attachments, publishes to Pub/Sub |
| **Dispatcher** | `backend/dispatcher/` | FastAPI / Cloud Run | Notification fan-out: in-app + email (Brevo) |
| **MCP Server** | `backend/mcp-server/` | FastMCP / Cloud Run | Exposes invoice data as MCP tools for AI agents |
| **Shared Library** | `backend/shared/` | Python package | Normalization, repositories, notifications, mailer |

### Processing Pipeline

```
Upload/Email  ->  Uploaded  ->  Queued  ->  Processing  ->  Ready for Review  ->  Approved  ->  Pushed to Excel
                                                |
                                          Failed / Needs Manual Review
```

Pipeline steps: Rotate PDF -> OCR (Google Vision) -> Extract (Gemini LLM) -> Verify Document -> Duplicate Check -> Validate -> Repair Pricing -> Classify

## Tech Stack

- **Frontend**: Next.js 16, React 19, TypeScript, shadcn/ui, Clerk auth
- **Backend**: Python 3.12, FastAPI, Pydantic
- **AI/ML**: Google Vision (OCR), Gemini (LLM extraction)
- **Database**: Supabase (PostgreSQL) with RLS
- **Storage**: Google Cloud Storage (PDFs)
- **Messaging**: Google Cloud Pub/Sub
- **Email**: Brevo (transactional), Gmail API / Microsoft Graph / IMAP (intake)
- **Payments**: Stripe
- **Infrastructure**: Google Cloud Run, Terraform, GitHub Actions
- **Auth**: Clerk (frontend), JWT (backend API, admin)

## Project Structure

```
InvoiceProcessor/
├── backend/
│   ├── api/                  # Backend API (FastAPI)
│   ├── worker-invoice-processor/  # Invoice processing worker
│   ├── worker-email-intake/  # Email polling worker
│   ├── dispatcher/           # Notification dispatcher
│   ├── mcp-server/           # MCP server
│   ├── shared/               # Shared Python library
│   └── db/
│       └── migrations/       # Supabase SQL migrations (0001-0008)
├── frontend/
│   ├── client/               # Customer-facing Next.js app
│   └── admin/                # Admin dashboard
├── infra/                    # Terraform (GCP infrastructure)
├── scripts/                  # Build and verification scripts
├── docs/                     # PRD and documentation
└── .github/workflows/        # CI/CD pipelines
```

## Development

### Prerequisites

- Python 3.12+
- Node.js 22+
- Terraform 1.5+

### Quick Start

```bash
# Backend — Invoice Processor
cd backend/worker-invoice-processor
pip install -e ../shared
pip install -r requirements.txt
python -m pytest tests/ -v --tb=short

# Backend — Email Intake
cd backend/worker-email-intake
pip install -e ../shared
pip install -e ".[dev]"
python -m pytest tests/ -v --tb=short

# Frontend Client
cd frontend/client
bun install
npm run dev

# Frontend Admin
cd frontend/admin
bun install
npm run dev
```

### Verification

Run all checks before pushing:

```bash
# Full verification (lint + types + tests + build)
bash scripts/verify-all.sh

# Quick mode (skips frontend build)
bash scripts/verify-all.sh --quick
```

Per-service commands:

| Service | Lint | Type Check | Test |
|---------|------|-----------|------|
| Invoice Processor | `ruff check src/ tests/` | `mypy src/` | `pytest tests/ -v --tb=short` |
| Email Intake | `ruff check src/ tests/` | `mypy src/` | `pytest tests/ -v --tb=short` |
| Backend API | `ruff check src/` | `mypy src/` | — |
| Dispatcher | `ruff check src/` | `mypy src/` | `pytest tests/ -v --tb=short` |
| Frontend Client | `npm run lint` | `npx tsc --noEmit` | `npx vitest run` |
| Frontend Admin | `npm run lint` | `npx tsc --noEmit` | — |

## Infrastructure

All GCP infrastructure is managed with Terraform in `infra/`.

### Environments

| Environment | Resource Suffix | State Prefix | Config |
|-------------|----------------|--------------|--------|
| Production | _(none)_ | `terraform/production` | `terraform.tfvars` |
| Staging | `-staging` | `terraform/staging` | `staging.tfvars` |

```bash
# Production
cd infra
terraform init -backend-config="prefix=terraform/production"
terraform plan

# Staging
terraform init -backend-config="prefix=terraform/staging" -reconfigure
terraform plan -var-file=staging.tfvars
```

### GCP Resources

- **Compute**: 6 Cloud Run services + 1 Cloud Run Job
- **Messaging**: Pub/Sub topics (invoice processing, notification dispatch)
- **Scheduling**: Cloud Scheduler (email intake every 5 min, notification reconcile every 2 min)
- **Storage**: GCS bucket (invoice PDFs), Artifact Registry (Docker images)
- **Secrets**: Google Secret Manager (18 secrets)
- **IAM**: Per-service service accounts, Workload Identity Federation for GitHub Actions

## CI/CD

Push to `main` auto-deploys to **staging**. Manual `workflow_dispatch` promotes to **production**.

| Workflow | Trigger Paths | Deploy Target |
|----------|--------------|---------------|
| `deploy-worker-invoice-processor.yml` | `backend/worker-invoice-processor/**`, `backend/shared/**` | Cloud Run Service |
| `deploy-worker-email-intake.yml` | `backend/worker-email-intake/**`, `backend/shared/**` | Cloud Run Job |
| `deploy-backend-api.yml` | `backend/api/**`, `backend/shared/**` | Cloud Run Service |
| `deploy-frontend.yml` | `frontend/client/**` | Cloud Run Service |
| `deploy-admin.yml` | `frontend/admin/**` | Cloud Run Service |
| `deploy-dispatcher.yml` | `backend/dispatcher/**`, `backend/shared/**` | Cloud Run Service |
| `deploy-mcp-server.yml` | `backend/mcp-server/**`, `backend/shared/**` | Cloud Run Service |

## Database

Supabase (PostgreSQL) with 8 migrations in `backend/db/migrations/`. Apply in order — see `backend/db/README.md`.

Key tables: `organizations`, `locations`, `users`, `invoices`, `line_items`, `vendor_rules`, `processing_jobs`, `email_ingestions`, `org_categories`, `org_fields`, `org_mappings`.

## License

See [LICENSE](LICENSE).
