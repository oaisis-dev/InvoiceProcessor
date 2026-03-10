# System Overview

## What Invoice Intelligence Does

Invoice Intelligence is an AI-powered invoice processing SaaS. It ingests PDF invoices (via web upload or email), extracts structured data using OCR and LLM, validates and classifies line items into GL accounts, and presents results for human review and export.

## Tech Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| Frontend | Next.js 16.1.6, React 19, TypeScript | Dashboard, upload, review UI |
| Auth | Clerk | Authentication, JWT, user sync |
| Backend | FastAPI, Python 3.12, async | Invoice processing pipeline |
| LLM | Google Gemini 2.5-flash | Data extraction, classification, repair |
| OCR | Google Cloud Vision API | PDF text extraction with layout |
| Database | Supabase (PostgreSQL) | All persistent state, RLS multi-tenancy |
| Storage | Google Cloud Storage | Invoice PDF files |
| Queue | Google Cloud Pub/Sub | Async processing trigger |
| Email | IMAP (Gmail) | Automated invoice ingestion |
| Infra | Terraform, Cloud Run, Cloud Scheduler | Serverless deployment |
| CI/CD | GitHub Actions + Workload Identity Federation | Automated test and deploy |
| Export | ExcelJS | XLSX generation for GL imports |

## High-Level Architecture

```
                         ┌─────────────────────────┐
                         │       CLIENTS            │
                         │  (Web Browser / Email)   │
                         └────────┬────────────────┘
                                  │
                    ┌─────────────┴──────────────┐
                    │                            │
                    ▼                            ▼
    ┌───────────────────────┐     ┌──────────────────────────┐
    │   Frontend Service    │     │   Email Intake Job        │
    │   (Next.js on         │     │   (Python on Cloud Run)   │
    │    Cloud Run)         │     │   Cron: every 5 minutes   │
    │                       │     │                          │
    │   - Auth (Clerk)      │     │   - IMAP polling         │
    │   - Upload → GCS      │     │   - PDF extraction       │
    │   - Review UI         │     │   - Dedup (hash + msgID) │
    │   - XLSX export       │     │   - Upload → GCS         │
    └───────┬───────────────┘     └──────────┬───────────────┘
            │                                │
            │  ┌──────────────────────┐      │
            └──▶  Google Cloud        ◀──────┘
               │  Storage (GCS)       │
               │  Bucket: invoices    │
               └──────────────────────┘
            │                                │
            │  ┌──────────────────────┐      │
            └──▶  Cloud Pub/Sub       ◀──────┘
               │  Topic: invoice-     │
               │  processing-beta     │
               └──────────┬───────────┘
                          │ push
                          ▼
    ┌─────────────────────────────────────────────────┐
    │            Processing Worker                     │
    │            (FastAPI on Cloud Run)                 │
    │                                                 │
    │   Pipeline Steps:                               │
    │   1. Rotate PDF    → PyMuPDF                    │
    │   2. OCR           → Cloud Vision API           │
    │   3. Extract       → Gemini LLM                 │
    │   4. Verify        → Non-invoice detection      │
    │   5. Dedup Check   → Advisory (vendor+inv#)     │
    │   6. Validate      → Totals, required fields    │
    │   7. Repair Price  → Gemini (conditional)       │
    │   8. Classify      → Gemini + vendor rules      │
    └──────────┬──────────────────────────────────────┘
               │
               ▼
    ┌──────────────────────┐
    │   Supabase           │
    │   (PostgreSQL)       │
    │                      │
    │   - invoices         │
    │   - line_items       │
    │   - processing_jobs  │
    │   - users/orgs       │
    │   - vendor_rules     │
    │   - email_ingestions  │
    │   - audit_logs       │
    │                      │
    │   RLS enforced on    │
    │   all tables         │
    └──────────────────────┘
```

## Data Flow: Invoice Lifecycle

### 1. Ingestion

**Web Upload:**
1. User uploads PDF(s) via frontend dashboard
2. Frontend API route uploads file to GCS (`invoices/{id}/{filename}`)
3. Creates invoice row in Supabase (status: `queued`)
4. Publishes message to Pub/Sub topic

**Email:**
1. Cloud Scheduler triggers email intake job every 5 minutes
2. Job connects to IMAP, searches for emails matching subject filter
3. Deduplicates by message ID and file hash (72-hour window)
4. Uploads each PDF attachment to GCS
5. Creates invoice row + email tracking records
6. Publishes to Pub/Sub

### 2. Processing

Pub/Sub pushes message to processing worker (Cloud Run). The worker runs an 8-step pipeline:

| Step | What | How | Weight |
|------|------|-----|--------|
| Rotate PDF | Fix orientation | PyMuPDF heuristics | 5% |
| OCR | Extract text | Vision API + grid layout | 28% |
| Extract | Structured data | Gemini + Pydantic schemas | 20% |
| Verify | Non-invoice? | LLM doc_type + heuristics | 5% |
| Dedup Check | Duplicate? | Advisory lock + vendor/inv# match | 5% |
| Validate | Fields + totals | Soft validation (warnings only) | 7% |
| Repair Pricing | Fix misalignment | Gemini (conditional) | 5% |
| Classify | GL categories | Gemini + vendor rules | 25% |

Result: status → `ready_for_review`, progress → 100%.

### 3. Review

User reviews extracted data in frontend:
- Edit metadata (vendor, invoice number, date, total)
- Edit line items (quantities, prices, categories, GL accounts)
- View confidence scores, validation warnings, duplicate alerts
- Approve or retry

### 4. Export

Approved invoices export to XLSX (ExcelJS) with GL account mappings for import into accounting systems.

## Invoice Status Machine

```
uploaded → queued → processing → ready_for_review → approved → exported
                        │                               │
                        └──── failed ◀─────────────────┘
                                          (retry)
```

Terminal states: `ready_for_review`, `approved`, `exported`, `failed`, `cancelled`.

## Multi-Tenancy Model

```
Organization
  └── Location(s)
       └── Users (admin | manager | staff)
            └── Invoices (org + location scoped)
```

- **Supabase RLS** enforces scoping at the database layer
- **Clerk JWT** carries user identity; mapped to org/location via users table
- **Admins** see all locations; **staff** see only their assigned location
- All API routes call `requireAuthContext()` which validates JWT, resolves org/location, and returns a scoped Supabase client
