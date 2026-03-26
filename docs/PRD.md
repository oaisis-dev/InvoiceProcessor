# Invoice Intelligence — Product Requirements Document

**Product**: Invoice Intelligence (I.I.)
**Company**: OAISIS (openoaisis.com)
**Version**: 1.0 (MVP)
**Last Updated**: 2026-02-08
**Authors**: Yaw Boateng, with input from Brent Reader, Christopher Cahill, Sachin Manikantan

> Documentation note (March 11, 2026): architecture, schema, and workflow sections remain useful, but some roadmap/status sections in this PRD reflect February planning snapshots rather than current delivery state. Current runtime auth is Clerk + Supabase, not Supabase Auth. Use Linear plus `docs/engineer-onboarding-readiness.md` when you need current execution truth.

---

## Table of Contents

1. [Product Overview](#1-product-overview)
2. [Current State Assessment](#2-current-state-assessment)
3. [Target Architecture](#3-target-architecture)
4. [MVP Scope (v1)](#4-mvp-scope-v1)
5. [Epics & User Stories](#5-epics--user-stories)
6. [Detailed Feature Specifications](#6-detailed-feature-specifications)
7. [Backend Bug Fix Sprint (Phase 0)](#7-backend-bug-fix-sprint-phase-0)
8. [Implementation Roadmap](#8-implementation-roadmap)
9. [Technical Decisions (Finalized)](#9-technical-decisions-finalized)
10. [Open Questions & Future Scope](#10-open-questions--future-scope)

---

## 1. Product Overview

### 1.1 Product Name & Vision

**Invoice Intelligence** is an AI-powered invoice processing platform for the restaurant industry. It eliminates manual invoice data entry by reading, understanding, classifying, and routing invoice data directly into existing accounting workflows — replacing hours of error-prone manual work with a drag-and-drop experience.

### 1.2 Problem Statement

Restaurant operators receive vendor invoices as PDFs (often scanned images), then manually re-type line items into accounting platforms like Restaurant365 (R365) or InfoSync. This process is:

- **Time-consuming**: Each invoice takes 10-30 minutes to process manually
- **Error-prone**: Manual data entry leads to misclassified expenses and billing disputes
- **Unscalable**: Multi-location operators multiply the problem across every site

### 1.3 Competitive Context

**R365 (Restaurant365)** — from industry research:
- Poor implementation/onboarding; promised setups never delivered
- Steep learning curve; overly-technical training
- Missing reporting features (task reporting, PO management, expense categorization)
- Billing disputes, forced contract extensions, unresponsive support

**InfoSync** — from industry research:
- Outdated/inefficient back-office software
- Integration problems between POS, payroll systems
- Errors from outsourced teams that clients must take responsibility for
- Cash deficits due to payment/tipping system issues

**OAISIS Differentiator**: AI-native invoice processing that works out of the box — no steep learning curve, no manual data entry. The system identifies items at the line-item level independent of vendor, then organizes them into the correct accounting categories automatically. The classification is flexible enough to handle vendor changes (e.g., recognizing "chicken" as "poultry" regardless of which vendor supplies it).

### 1.4 Target Users

| Role | Description |
|------|-------------|
| **Restaurant Operator (Location Admin)** | Runs one location. Uploads/deletes invoices for their own location, reviews results, and exports to assigned sheet destinations |
| **Back-Office Staff** | Day-to-day invoice handling for one location. Drag-and-drop upload, inline corrections, verification. No cross-location visibility |
| **Admin / Multi-Location Manager** | Corporate-level visibility across locations. Configures vendor rules, export routing, and oversight/audit workflows |

### 1.5 Team

| Member | Role | Domain | Status |
|--------|------|--------|--------|
| Yaw Boateng | Engineering Lead | yaw@openoaisis.com | Active |
| Brent Reader | Product/Operations | brent@openoaisis.com | Active |
| Christopher Cahill | Strategy/Product | chris@openoaisis.com | Active |
| Sachin Manikantan | Engineering (Backend/GCP) | sachin@openoaisis.com | Active |
| Subbu Reddy | Engineering (Infrastructure) | subbu@openoaisis.com | Inactive |
| Abhishek | Backend Dev (InvoiceProcessor) | GitHub: CGA21 | Inactive |
| Sai Sruthi | Backend Dev (InvoiceProcessor) | esaisruthi5@gmail.com | Inactive |
| Nathnael | Backend Dev / Testing | GitHub: Nathnael7 | Inactive |

### 1.6 Commercial Assumptions (From MVP Scope Responses)

- **MVP pricing model**: flat monthly fee of **$100 per location**. Usage tiers above a threshold are a future pricing evolution.
- **Early target groups**: Fox Restaurant Group (~100 locations) and Twin Peaks (~120 locations).
- **Known unknowns**: exact invoice volume and vendor-format concentration are still TBD with customers.
- **Prior validation**: A successful demo was given to Twin Peaks, confirming market interest. However, the demo system was not robust enough for scalable enterprise use — the current rebuild addresses that gap.

---

## 2. Current State Assessment

### 2.1 What Exists Today

The active repo now contains both the product frontend and the processing workers:

- `frontend/`: Next.js App Router application with Clerk auth, Supabase access, upload/review/export flows, and settings surfaces.
- `worker-invoice-processor/`: Python FastAPI/worker code for OCR, extraction, classification, and persistence.
- `worker-email-intake/`: Python email intake worker (Cloud Run Job) for polling email accounts and queuing invoice attachments.
- `db/`: Supabase/Postgres migrations for organizations, locations, users, invoices, audit logs, email intake, and auth identity support.

**Current runtime tech stack**:
- **BaaS Platform**: Supabase (PostgreSQL, Storage, Real-time)
- **Backend**: FastAPI on GCP Cloud Run (AI pipeline + complex business logic)
- **Frontend**: Next.js (App Router) + TypeScript on Vercel
- **Database**: PostgreSQL via Supabase (single database, no MongoDB)
- **AI/OCR**: Google Cloud Vision API + Google Gemini 1.5 Flash
- **Auth**: Clerk + Supabase; see §3.4
- **Email intake**: location-scoped worker flow with IMAP/SMTP config and Cloud Run job deployment model
- **Processing model**: event-driven worker pipeline with DB checkpoints, RLS-aware data access, and frontend polling/real-time updates

**Key Files**:

| File | Purpose |
|------|---------|
| `frontend/src/app/` | Dashboard, upload, settings, auth, and API route surfaces |
| `frontend/src/app/api/webhooks/clerk/route.ts` | Clerk identity linking webhook |
| `frontend/src/lib/authz.ts` | Current app-user authz resolution and location scoping |
| `worker-invoice-processor/src/main.py` | Invoice processor service entry point |
| `worker-email-intake/src/main.py` | Email intake worker/job entry point |
| `worker-invoice-processor/src/pipeline/orchestrator.py` | Sequential processing pipeline |
| `worker-invoice-processor/src/pipeline/steps/` | OCR, extraction, validation, classification, duplicate handling |
| `worker-invoice-processor/src/repositories/` | Supabase/Postgres data access layer |
| `db/migrations/` | Canonical schema and follow-on migrations |

### 2.2 What Does NOT Exist Yet

- Finalized open-sign-up provisioning across environments
- Completed beta/prod environment separation docs and owner matrix
- Production-ready multi-organization email injection configuration
- Completed launch runbook, rollback plan, and production readiness checklist
- Finished self-serve billing / subscription flow
- Finalized org-invite / org-consolidation model for the open-system go-to-market direction
- Direct R365 / InfoSync integrations

### 2.3 Known Bugs (10 Critical - RESOLVED)

These were the original pre-rebuild pipeline blockers. They are retained here as historical context for the cleanup that made the pipeline runnable:

| # | Location | Bug | Fix |
|---|----------|-----|-----|
| A | `services/processor.py:70` | `!` instead of `not` (syntax error) | `if not validate_invoice_data(data):` |
| B | `services/processor.py:70` | `validate_invoice_data` never imported | Add `from Vendor_Processing.preprocessor import validate_invoice_data` |
| C | `services/processor.py:101` | `str(ins_id.uuid4())` — strings don't have `.uuid4()` | `uid = str(ins_id)` |
| D | `services/processor.py:96` | `write_invoice_files` called with 2 args, needs 3 | Add `output_excel` path parameter |
| E | `scheduler/jobs.py:26,28,54` | Functions used without module prefix | `mail.connect_to_mailbox()`, etc. |
| F | `scheduler/jobs.py` | `concurrent.futures` never imported | `import concurrent.futures` |
| G | `services/processor.py:32-35` | Classification assigns dict tuples not strings | Use `list(cl.values())` |
| H | `db/store_metadata.py` | Duplicate function definitions | Remove first definition, add `import os, logging` |
| I | `api/dl_api_client.py:94-95` | Empty values (`'id': ,`) — syntax error | Add `None` placeholders |
| J | `.env.example` vs `db/connection.py` | Env var mismatch: `MONGO_DB_NAME` vs `MONGO_DB` | Standardize to `POSTGRES_DB` |

---

## 3. Target Architecture

### 3.1 System Architecture

The application uses a **two-channel architecture**: the Next.js frontend talks to Supabase directly for reads, real-time subscriptions, auth, and simple writes; and to FastAPI for AI processing, complex business logic, and workflows.

```
+--------------------------------------------------------------+
|                  FRONTEND (Next.js App Router)                |
|  +----------+----------+----------+----------+-----------+   |
|  |Dashboard | All      | Upload   | Settings | Processing|   |
|  |          | Invoices |          |          | History   |   |
|  +----------+----------+----------+----------+-----------+   |
+---------------+----------------------------------+-----------+
                |                                  |
    Supabase Client                         fetch() / API Client
    (PostgREST + RLS)                       (REST API)
    ├── Auth                                ├── POST /upload
    ├── Real-time subscriptions             ├── POST /approve
    ├── Storage (PDF upload)                ├── POST /export
    ├── Simple reads/filters                └── Complex operations
    └── Inline field edits
                |                                  |
+---------------v--------------+   +---------------v-----------+
|          SUPABASE            |   |    FASTAPI (Python)        |
|                              |   |    on GCP Cloud Run        |
|  ├── PostgreSQL (hosted)     |<──|                            |
|  │   (full schema below)     |   |  ├── AI Processing Pipeline|
|  ├── Auth (see §3.4)        |   |  │   ├── OCR (Vision API)  |
|  ├── Storage (PDF files)     |   |  │   ├── LLM (Gemini)     |
|  ├── Real-time engine        |   |  │   ├── Classification    |
|  └── Row Level Security      |   |  │   └── Excel generation |
|                              |   |  ├── Approval workflow     |
+------------------------------+   |  ├── Export logic          |
                                   |  └── Vendor rules engine   |
                                   +----------------------------+
                                               |
+----------------------------------------------v---------------+
|                  EXTERNAL SERVICES                            |
|  +----------+----------+----------+--------------------------+
|  | Google   | Google   | OneDrive/| R365/InfoSync            |
|  | Vision   | Gemini   | GSheets  | (Future)                 |
|  | (OCR)    | (LLM)    | (Export) |                          |
|  +----------+----------+----------+--------------------------+
+--------------------------------------------------------------+
```

**Why two channels**: Simple reads (list invoices, get details, filter by status) go through Supabase's PostgREST, which is a battle-tested Postgres query proxy. FastAPI handles compute-heavy AI processing and multi-step business logic. This naturally separates read-heavy UI traffic from compute-heavy processing traffic.

### 3.1.1 Platform Decision: Supabase (not Convex)

**Evaluated**: Supabase (PostgreSQL-based BaaS) vs Convex (reactive document-store BaaS).

**Chose Supabase because**:
- The AI processing pipeline (OCR, Gemini, PyMuPDF, Pandas, openpyxl) is Python. With Convex, we'd still need a separate Python microservice — two backends. With Supabase, FastAPI is the single backend.
- Invoice Intelligence is query-heavy and aggregation-heavy (dashboard stats, filtered invoice lists, category spending reports). SQL handles this natively; Convex requires manual aggregation in application code.
- Multi-tenant data isolation via Row Level Security enforces `org_id` filtering at the database level. Convex relies on application-level enforcement in every function.
- PostgreSQL is portable — `pg_dump` to migrate anywhere. Convex is a proprietary document format with high lock-in.
- The data model is inherently relational (orgs → locations → users → invoices → line items). Foreign keys and JOINs are natural; Convex's document model would fight this structure.

**Where Convex would have been better**: Real-time reactivity. Convex's automatic UI updates on data changes are superior to Supabase's channel-based subscriptions. For Invoice Intelligence, this advantage is limited to the processing status feature — one feature vs. the query/aggregation needs that touch every page.

### 3.2 Database Strategy

**PostgreSQL via Supabase** (single database, no MongoDB):

The previous codebase used MongoDB. That has been dropped. All data lives in Supabase-hosted PostgreSQL. The schema uses **relational tables** for structured data with foreign keys and indexes, and **JSONB columns** for schema-flexible data that varies by vendor.

**Design principles**:
- **UUIDs as primary keys** — safe to expose in URLs and API responses, non-guessable, no information leakage
- **Denormalize fields you filter on** — common query fields (vendor_name, invoice_number, invoice_date, total_amount) are top-level columns AND stored in JSONB. The columns are for fast indexed queries; the JSONB is the full extraction result.
- **`org_id` on every tenant-scoped table** — every query includes `WHERE org_id = :org_id`. Enforced by RLS policies at the database level.

### 3.2.1 Schema

#### `organizations` — Top-level tenant (one per restaurant group)

| Column | Type | Notes |
|--------|------|-------|
| `id` | UUID PK | |
| `name` | TEXT NOT NULL | "Joe's Restaurant Group" |
| `slug` | TEXT UNIQUE NOT NULL | URL-safe identifier |
| `logo_url` | TEXT | Branding |
| `settings` | JSONB DEFAULT '{}' | Export prefs, notification toggles, cloud sheet connection info |
| `created_at` | TIMESTAMPTZ | |
| `updated_at` | TIMESTAMPTZ | |

**Why `settings` is JSONB**: Org-level preferences evolve constantly. No migration needed when adding a new toggle.

#### `locations` — Physical restaurant sites

| Column | Type | Notes |
|--------|------|-------|
| `id` | UUID PK | |
| `org_id` | UUID FK → organizations | Tenant scoping |
| `name` | TEXT NOT NULL | "Downtown Location" |
| `address` | TEXT | Full address string |
| `is_active` | BOOLEAN DEFAULT true | |
| `created_at` | TIMESTAMPTZ | |
| `updated_at` | TIMESTAMPTZ | |

**Index**: `(org_id)`

#### `users` — Synced from auth provider, not the auth source of truth

| Column | Type | Notes |
|--------|------|-------|
| `id` | UUID PK | |
| `org_id` | UUID FK → organizations | Tenant scoping |
| `location_id` | UUID FK → locations (nullable) | NULL = org-wide access |
| `external_id` | TEXT UNIQUE NOT NULL | Auth provider user ID |
| `email` | TEXT NOT NULL | |
| `display_name` | TEXT | |
| `role` | TEXT NOT NULL DEFAULT 'staff' | 'admin', 'manager', 'staff' |
| `is_active` | BOOLEAN DEFAULT true | |
| `created_at` | TIMESTAMPTZ | |
| `updated_at` | TIMESTAMPTZ | |

**Indexes**: `(org_id)`, `(external_id)`

**Why `location_id` is nullable**: Admins and multi-location managers operate across all locations. Staff may be scoped to one.

#### `invoices` — Core table (one row per uploaded PDF)

| Column | Type | Notes |
|--------|------|-------|
| `id` | UUID PK | |
| `org_id` | UUID FK → organizations | Tenant scoping |
| `location_id` | UUID FK → locations (nullable) | |
| `status` | TEXT NOT NULL DEFAULT 'uploaded' | See §3.8 for all states |
| `processing_stage` | TEXT | Current stage within 'processing': 'ocr', 'extraction', 'validation', 'classification', NULL |
| `source` | TEXT NOT NULL DEFAULT 'web_upload' | 'web_upload' or 'email' |
| `vendor_name` | TEXT | Denormalized for filtering |
| `invoice_number` | TEXT | Denormalized for search |
| `invoice_date` | DATE | Denormalized for date range queries |
| `total_amount` | NUMERIC(12,2) | Denormalized for sorting/aggregation |
| `original_filename` | TEXT NOT NULL | |
| `stored_path` | TEXT NOT NULL | Path in Supabase Storage |
| `metadata` | JSONB DEFAULT '{}' | Full vendor/customer/invoice info |
| `raw_text` | TEXT | OCR output |
| `confidence_scores` | JSONB | Per-field confidence from AI |
| `uploaded_by` | UUID FK → users (nullable) | NULL for email-ingested |
| `approved_by` | UUID FK → users (nullable) | |
| `uploaded_at` | TIMESTAMPTZ NOT NULL | |
| `processed_at` | TIMESTAMPTZ | |
| `approved_at` | TIMESTAMPTZ | |
| `exported_at` | TIMESTAMPTZ | |
| `rejection_note` | TEXT | If sent back for manual review |
| `created_at` | TIMESTAMPTZ | |
| `updated_at` | TIMESTAMPTZ | |

**Indexes**: `(org_id)`, `(org_id, status)`, `(org_id, vendor_name)`, `(org_id, invoice_date DESC)`, `(org_id, invoice_number)`

**Why `status` is TEXT not ENUM**: PostgreSQL enums require a migration to add values. TEXT with application-level validation allows status evolution without schema changes.

**Why per-state timestamps**: `uploaded_at`, `processed_at`, `approved_at`, `exported_at` enable calculating processing time, review time, and "total time saved" — a key dashboard metric.

#### `invoice_line_items` — One row per extracted line item

| Column | Type | Notes |
|--------|------|-------|
| `id` | UUID PK | |
| `invoice_id` | UUID FK → invoices ON DELETE CASCADE | |
| `sort_order` | SMALLINT NOT NULL | Preserve original document order |
| `quantity` | NUMERIC(10,3) | |
| `size` | TEXT | "10 LB", "1 GAL", etc. |
| `unit` | TEXT | |
| `description` | TEXT | |
| `item_code` | TEXT | |
| `unit_price` | NUMERIC(12,4) | |
| `extended_price` | NUMERIC(12,2) | |
| `category` | TEXT | "COS-SEAFOOD", "PRODUCE", etc. |
| `account` | INTEGER | |
| `sub_account` | INTEGER | |
| `extra` | JSONB DEFAULT '{}' | Vendor-specific fields |
| `created_at` | TIMESTAMPTZ | |
| `updated_at` | TIMESTAMPTZ | |

**Indexes**: `(invoice_id)`, `(category)`

**Why normalized columns + JSONB `extra`**: Core fields (qty, description, price, category) are universal across vendors and need SQL aggregation (`SUM(extended_price) GROUP BY category`). Vendor-specific extras (pack size, catch weight, lot number) go in JSONB.

#### `vendor_rules` — Per-vendor configuration per org

| Column | Type | Notes |
|--------|------|-------|
| `id` | UUID PK | |
| `org_id` | UUID FK → organizations | |
| `vendor_name` | TEXT NOT NULL | |
| `is_active` | BOOLEAN DEFAULT true | |
| `field_mappings` | JSONB DEFAULT '{}' | e.g. `{"Ext Price": "extended_price"}` |
| `category_overrides` | JSONB DEFAULT '{}' | e.g. `{"12345": "COS-SEAFOOD"}` |
| `approved_emails` | TEXT[] DEFAULT '{}' | Email addresses this vendor sends from |
| `created_at` | TIMESTAMPTZ | |
| `updated_at` | TIMESTAMPTZ | |

**Unique index**: `(org_id, vendor_name)`

#### `processing_jobs` — Tracks processing attempts with per-stage detail

| Column | Type | Notes |
|--------|------|-------|
| `id` | UUID PK | |
| `invoice_id` | UUID FK → invoices ON DELETE CASCADE | |
| `attempt` | SMALLINT NOT NULL DEFAULT 1 | Retry tracking |
| `status` | TEXT NOT NULL DEFAULT 'pending' | pending, running, completed, failed |
| `stage` | TEXT | 'ocr', 'extraction', 'classification', 'export' |
| `started_at` | TIMESTAMPTZ | |
| `completed_at` | TIMESTAMPTZ | |
| `error_message` | TEXT | |
| `metadata` | JSONB DEFAULT '{}' | Timing per stage, model versions |
| `created_at` | TIMESTAMPTZ | |

**Index**: `(invoice_id)`

**Why separate from invoices**: An invoice may be processed multiple times (retry on failure, re-process after vendor rule change). Each attempt is a distinct record.

#### `audit_logs` — Immutable, append-only action log

| Column | Type | Notes |
|--------|------|-------|
| `id` | UUID PK | |
| `org_id` | UUID FK → organizations | |
| `user_id` | UUID FK → users (nullable) | NULL for system actions |
| `action` | TEXT NOT NULL | e.g. 'invoice.uploaded', 'invoice.field_corrected', 'invoice.approved' |
| `resource_type` | TEXT NOT NULL | 'invoice', 'vendor_rule', 'setting' |
| `resource_id` | UUID | The resource acted upon |
| `changes` | JSONB | Before/after for corrections |
| `ip_address` | INET | |
| `created_at` | TIMESTAMPTZ NOT NULL | |

**Indexes**: `(org_id, created_at DESC)`, `(resource_type, resource_id)`

**No `updated_at`**: Audit logs are immutable. They are never modified or deleted.

#### Tables intentionally omitted from MVP

- **No separate `settings` table** — `organizations.settings` JSONB covers org-level preferences.
- **No `email_ingestion_log`** — `invoices.source` + audit logs cover email tracking.
- **No `file_uploads` table** — File reference lives on `invoices.stored_path`. Add if multi-file-per-invoice is needed later.

#### Relationship summary

```
organizations ─┬── locations
               ├── users
               ├── vendor_rules
               ├── audit_logs
               └── invoices ─┬── invoice_line_items
                             ├── processing_jobs
                             └── audit_logs (via resource_id)
```

#### Finalized schema adjustments (implemented in baseline migration)

Migration: `db/migrations/0001_mvp_baseline.up.sql`

- Added explicit `CHECK` constraints for `users.role`, `invoices.status`, `invoices.processing_stage`, `invoices.source`, and `processing_jobs.status/stage`.
- Added canonical index set for the core query paths (`org_id + status/vendor/date/number`, invoice line item lookup, vendor-rule uniqueness, and audit timelines).
- Added `updated_at` trigger automation on mutable tables (`organizations`, `locations`, `users`, `invoices`, `invoice_line_items`, `vendor_rules`).
- Added RLS-ready policy function `current_user_org_id()` to support either `users.id = auth.uid()` or `users.external_id = auth.jwt()->>'sub'`.

### 3.3 Row Level Security (Multi-Tenancy)

All tenant-scoped tables have RLS policies enforcing `org_id` isolation at the database level. Even if application code has a bug (missing WHERE clause), the database refuses to return data from the wrong org.

**Auth-provider-agnostic design**: RLS is written so it works with either Supabase Auth or a third-party provider (e.g. Clerk). The policy resolves the current user’s identity and looks up `org_id` from the application `users` table.

- **Supabase Auth**: use `auth.uid()`; ensure application `users.id` aligns with Supabase auth user id (or sync from `auth.users`).
- **Third-party (Clerk, WorkOS, etc.)**: use `auth.jwt()->>'sub'` (provider’s user id) and match on `users.external_id`. Configure the provider as a Supabase third-party auth provider so Supabase accepts its JWT.

Example policies:

**With Supabase Auth** (`users.id` = Supabase auth user id):
```sql
CREATE POLICY org_isolation ON invoices
  USING (org_id = (SELECT org_id FROM users WHERE id = auth.uid()));
```

**With third-party auth** (e.g. Clerk; `users.external_id` = provider user id, e.g. `auth.jwt()->>'sub'`):
```sql
CREATE POLICY org_isolation ON invoices
  USING (org_id = (SELECT org_id FROM users WHERE external_id = (auth.jwt()->>'sub')));
```

Use one pattern consistently for all tenant-scoped tables; the choice is determined by the chosen auth provider (see §3.4).

### 3.4 Authentication

**Current runtime decision**: **Clerk + Supabase**.

- Clerk handles sign-in/sign-up UX and session management in the Next.js frontend.
- Supabase remains the database, storage, and RLS layer.
- Application authorization resolves through the `public.users` table using Clerk user identifiers (`external_id`, `clerk_dev_id`, `clerk_prod_id`).
- Some environments still use pre-provisioned app users; open-signup auto-provisioning is planned but not yet the guaranteed default runtime path.

**Implementation**: Sign-in/sign-out via Clerk in the Next.js frontend; protected routes with Clerk middleware; backend and server-side routes resolve app-user context through Supabase-backed lookups in `public.users`. Clerk webhooks link identity records into the application user table so RLS and app-level authz resolve `org_id`, `role`, and `location_id` correctly.

**Alternative / future evolution**:

| Need | Alternative | Notes |
|------|-------------|--------|
| Enterprise SSO (SAML, Okta, Azure AD), Directory Sync | **WorkOS** | Same pattern as Clerk: third-party auth in Supabase, RLS on `auth.jwt()->>'sub'` and app-user identity columns. Use when a design partner requires IdP SSO beyond Clerk's current setup. |
| Own the auth stack, minimize SaaS | **Better Auth** | Configure Supabase to accept custom JWT; use RLS with `auth.jwt()->>'sub'` and app-user identity mapping, or custom claim mapping. |
| Native Supabase-only auth | **Supabase Auth** | Still technically viable, but no longer the active runtime baseline for this repo. |

**Key architectural constraint**: The chosen auth provider must work with Supabase RLS. With **Clerk / other third-party providers**, configure Supabase to accept the JWTs and write policies using the user identity in the token (`auth.jwt()->>'sub'`) plus the application `users` table. RLS is not tied to a single auth implementation (see §3.3).

**Not affected by auth choice**: The Google Sheets / OneDrive integration uses separate OAuth flows with data-access scopes (e.g. `spreadsheets`, `Files.ReadWrite`). These are independent of the sign-in provider and are handled by FastAPI as distinct "Connect your spreadsheet" flows. Sign-in OAuth (identity) and API-access OAuth (data permissions) are separate token lifecycles stored in different places.

### 3.5 Cloud Sheet Integration (OAuth Architecture)

Cloud sheet export (OneDrive / Google Sheets) uses a **separate OAuth flow** from sign-in:

1. User goes to Settings → "Connect Google Sheets" (or OneDrive)
2. FastAPI initiates OAuth with the appropriate provider, requesting data-access scopes
3. Provider shows consent screen ("Invoice Intelligence wants to edit your spreadsheets")
4. User approves → FastAPI receives access_token + refresh_token
5. Refresh token is encrypted and stored in `organizations.settings` JSONB
6. On export, FastAPI uses the stored refresh token to obtain a fresh access token and write to the sheet

| Token | Purpose | Storage | Manager |
|-------|---------|---------|---------|
| Sign-in session | "Who is this user?" | Auth provider (JWT) | Auth provider |
| Google Sheets refresh token | "Can we write to their spreadsheet?" | `organizations.settings` (encrypted) | FastAPI |
| OneDrive refresh token | "Can we write to their Excel workbook?" | `organizations.settings` (encrypted) | FastAPI |

### 3.6 Invoice Processing Architecture

The invoice processing pipeline has two ingestion paths (web upload and email polling) that feed into a single processing function. The architecture accounts for GCP Cloud Run's request-driven model — instances can scale to zero between requests, so persistent background processes (like APScheduler) won't survive.

#### 3.6.1 Two-Phase Approach: MVP (Option B) → Production (Option C)

**MVP — Background Tasks (Option B)**

For initial development and launch, processing uses FastAPI's built-in `BackgroundTasks`:

```
WEB UPLOAD:
User uploads PDF(s)
  → POST /api/invoices/upload
  → FastAPI saves files to Supabase Storage
  → Creates invoice records (status: 'queued')
  → Returns immediately to frontend with invoice IDs
  → Kicks off processing via BackgroundTasks (runs after response)
  → Status updates: queued → processing → ready_for_review/failed
  → Updates flow through Postgres → Supabase Real-time → frontend

EMAIL POLLING:
GCP Cloud Scheduler → POST /internal/poll-email (every 5 min)
  → FastAPI checks IMAP inbox
  → Saves attachments to Supabase Storage
  → Creates invoice records (status: 'queued')
  → Processes via BackgroundTasks
  → Sends reply email on completion

BATCH (20 files):
  → All 20 records created instantly (user sees them appear)
  → Processing runs concurrently (ThreadPoolExecutor, e.g. 4 at a time)
  → Each invoice transitions independently through statuses
  → Frontend shows per-file progress via real-time subscriptions
```

**Pros**: Simple, no new dependencies, fast upload response, works for moderate batch sizes.
**Cons**: Long background tasks risk being killed if Cloud Run scales down the instance. Acceptable for MVP volumes.

**Production — Cloud Tasks Queue (Option C)**

When scaling or hardening for production, replace BackgroundTasks with GCP Cloud Tasks:

```
WEB UPLOAD:
User uploads PDF(s)
  → POST /api/invoices/upload
  → Saves files, creates records (status: 'queued')
  → Enqueues one Cloud Task per invoice:
      POST /internal/process/{invoice_id}
  → Returns immediately to frontend

CLOUD TASKS DELIVERS:
  → POST /internal/process/{invoice_id}
  → Dedicated Cloud Run request with its own timeout (up to 60 min)
  → Runs full pipeline, updates status
  → If request fails, Cloud Tasks retries automatically (exponential backoff)

EMAIL POLLING:
  → Same as MVP, but enqueues Cloud Tasks instead of BackgroundTasks
```

```
┌─────────────┐     ┌──────────────┐     ┌─────────────────┐
│  Frontend    │     │  Cloud       │     │  FastAPI on      │
│  uploads     │────▶│  Tasks       │────▶│  Cloud Run       │
│  PDF(s)      │     │  Queue       │     │                  │
└─────────────┘     │              │     │ /internal/process │
                    │  ┌─────────┐ │     │ /{invoice_id}     │
┌─────────────┐     │  │ task 1  │ │     │                  │
│  Cloud       │     │  │ task 2  │ │     │  ┌────────────┐ │
│  Scheduler   │────▶│  │ task 3  │ │────▶│  │ OCR        │ │
│  (5 min)     │     │  │ ...     │ │     │  │ Extraction │ │
└─────────────┘     │  │ task N  │ │     │  │ Classify   │ │
                    │  └─────────┘ │     │  │ Store      │ │
                    └──────────────┘     │  └────────────┘ │
                                        └────────┬────────┘
                                                 │ UPDATE status
                                                 ▼
                                        ┌─────────────────┐
                                        │  Supabase        │
                                        │  PostgreSQL      │
                                        │       │          │
                                        │  Real-time ──────────▶ Frontend
                                        └─────────────────┘
```

**Pros of Option C**:
- Each invoice is an independent request with dedicated timeout
- Built-in retry with configurable backoff (implements PRD's "retry with enhanced prompts")
- Failed invoices retry independently — batch failures don't affect other invoices
- Cloud Run auto-scales: N tasks can spawn N instances
- Queue visibility for monitoring and debugging
- Pure request-driven, fits Cloud Run perfectly

**Migration path**: The processing function is identical in both options. Only the trigger mechanism changes — from `BackgroundTasks.add_task(process_invoice, id)` to `cloud_tasks.enqueue(process_invoice_url, id)`.

#### 3.6.2 The Processing Function

The core processing logic is a single, stateless, idempotent function. It doesn't care how it was triggered (BackgroundTasks or Cloud Tasks). Given an `invoice_id`, it's safe to call multiple times (for retries).

```
process_invoice(invoice_id):
    invoice = db.get(invoice_id)

    # Stage 1: OCR
    update_status(invoice_id, 'processing', stage='ocr')
    create_processing_job(invoice_id, attempt=N)
    raw_text = google_vision_ocr(invoice.stored_path)
    save_raw_text(invoice_id, raw_text)

    # Stage 2: LLM Extraction
    update_status(invoice_id, 'processing', stage='extraction')
    metadata = gemini_extract(raw_text)
    save_metadata(invoice_id, metadata)
    denormalize_query_fields(invoice_id, metadata)
        → vendor_name, invoice_number, invoice_date, total_amount

    # Stage 3: Validation
    if not validate(metadata):
        update_status(invoice_id, 'failed', note='validation failed')
        return

    # Stage 4: Classification + Account Mapping
    update_status(invoice_id, 'processing', stage='classification')
    apply_vendor_rules(invoice_id, org_id)  ← check vendor_rules table
    classified_items = classify_and_map(metadata.line_items)
    save_line_items(invoice_id, classified_items)

    # Stage 5: Done
    update_status(invoice_id, 'ready_for_review')
    complete_processing_job(invoice_id, attempt=N)
```

Each `update_status()` writes to Postgres, which Supabase Real-time broadcasts to subscribed frontend clients. Users watch invoices progress through stages without polling.

#### 3.6.3 Email Polling: Cloud Scheduler Replaces APScheduler

The current codebase uses APScheduler running in-memory. This breaks on Cloud Run (instances scale to zero). Replace with GCP Cloud Scheduler:

| Component | Before (APScheduler) | After (Cloud Scheduler) |
|-----------|---------------------|------------------------|
| Where it runs | In-memory, inside FastAPI process | GCP-managed, external to Cloud Run |
| Trigger | Internal timer | HTTP POST to `/internal/poll-email` |
| Survives scale-to-zero | No | Yes |
| Configuration | Python code | GCP Console / Terraform |

Cloud Scheduler sends `POST /internal/poll-email` every 5 minutes. The endpoint:
1. Connects to IMAP inbox
2. Extracts emails with subject "Invoice Upload"
3. Saves attachments to Supabase Storage
4. Creates invoice records with `source: 'email'`
5. Triggers processing (BackgroundTasks for MVP, Cloud Tasks for production)
6. Sends success/failure reply emails

#### 3.6.4 Internal Endpoints (Not Exposed Publicly)

These endpoints are called by Cloud Scheduler, Cloud Tasks, or internal services — not by the frontend:

| Endpoint | Trigger | Purpose |
|----------|---------|---------|
| `POST /internal/poll-email` | Cloud Scheduler (every 5 min) | Check inbox, create invoices, trigger processing |
| `POST /internal/process/{invoice_id}` | BackgroundTasks (MVP) or Cloud Tasks (production) | Run full AI pipeline for one invoice |

These should be protected via Cloud Run IAM (only allow invocations from Cloud Scheduler / Cloud Tasks service accounts) or an internal API key.

### 3.7 Real-Time Status Updates

Supabase Real-time listens to PostgreSQL's write-ahead log (WAL). When a row changes, it broadcasts that change to subscribed clients. This is event-driven ("row X changed") not query-driven ("the query result changed").

#### 3.7.1 Real-Time vs Polling Decision Matrix

| Feature | Method | Rationale |
|---------|--------|-----------|
| Processing progress | **Real-time subscription** | Users actively watching, time-sensitive |
| New invoices (email ingestion) | **Real-time subscription** | Should appear without refresh |
| Invoice detail updates | **Real-time subscription** | User is focused on this invoice |
| Dashboard stats | **Polling (30s)** | Aggregate data, staleness acceptable |
| All Invoices list | **Initial fetch + real-time INSERTs** | List is fetched on load; new ones stream in |
| Processing history | **Fetch on mount** | Historical data, not time-sensitive |

**Rationale for polling dashboard stats**: Supabase real-time pushes row changes, not aggregate recalculations. To get real-time counts, you'd subscribe to all invoice changes and recalculate client-side — inefficient at scale. For dashboard numbers, 30-second staleness is invisible to users. If real-time stats become critical later, maintain an `org_stats` table updated via database triggers.

#### 3.7.2 Schema Addition: `processing_stage`

To show granular progress within the `processing` status, add a column:

```sql
ALTER TABLE invoices ADD COLUMN processing_stage TEXT;
-- Values: 'ocr', 'extraction', 'validation', 'classification', NULL
```

This enables UI feedback like:
- "Processing (Reading document...)" — stage: `ocr`
- "Processing (Extracting data...)" — stage: `extraction`
- "Processing (Classifying items...)" — stage: `classification`

Rather than a static "Processing..." for 30-60 seconds.

#### 3.7.3 Three Real-Time Use Cases

**1. Processing Progress (Primary Use Case)**

User uploads invoices and watches each transition through stages.

Frontend subscription:
```typescript
supabase
  .channel('processing-progress')
  .on(
    'postgres_changes',
    {
      event: 'UPDATE',
      schema: 'public',
      table: 'invoices',
      filter: `id=in.(${invoiceIds.join(',')})`
    },
    (payload) => {
      updateInvoiceStatus(payload.new.id, payload.new.status, payload.new.processing_stage)
    }
  )
  .subscribe()
```

Backend writes (in `process_invoice()`):
```python
def update_status(invoice_id: str, status: str, stage: str = None, error: str = None):
    supabase.table('invoices').update({
        'status': status,
        'processing_stage': stage,
        'error_message': error,
        'updated_at': datetime.utcnow().isoformat()
    }).eq('id', invoice_id).execute()
```

Each `update_status()` triggers a real-time broadcast. Frontend receives updates within ~100-200ms.

**2. New Invoices Appearing (Email Ingestion)**

When email poller creates invoices, they appear on All Invoices / Dashboard without refresh.

```typescript
supabase
  .channel('new-invoices')
  .on(
    'postgres_changes',
    {
      event: 'INSERT',
      schema: 'public',
      table: 'invoices',
      filter: `org_id=eq.${orgId}`
    },
    (payload) => {
      addInvoiceToList(payload.new)
    }
  )
  .subscribe()
```

Note: RLS policies apply to real-time subscriptions. Users only receive events for rows they have access to.

**3. Dashboard Stats (Polling)**

```typescript
const { data: stats } = useQuery({
  queryKey: ['dashboard-stats', orgId],
  queryFn: () => supabase.rpc('get_dashboard_stats', { org_id: orgId }),
  refetchInterval: 30000, // Refresh every 30 seconds
  staleTime: 10000,
})
```

#### 3.7.4 Subscription Lifecycle Management

**When to subscribe:**
- Upload modal: Subscribe when upload completes, unsubscribe when modal closes or all invoices reach terminal state
- All Invoices page: Subscribe to INSERTs for the org while page is mounted
- Invoice detail page: Subscribe to that single invoice ID while viewing

**When to unsubscribe:**
- Component unmount (React useEffect cleanup)
- All tracked invoices reach terminal state (`ready_for_review`, `failed`, `cancelled`, `approved`, `exported`)
- User navigates away

**Terminal states** (stop watching these invoices):
- `ready_for_review` — processing complete, waiting for human
- `failed` — processing failed, needs intervention
- `cancelled` — user deleted/cancelled while processing
- `approved` — human approved
- `exported` — pushed to spreadsheet

**Connection efficiency**: Multiple subscriptions share one WebSocket connection per Supabase client. Channels are lightweight. However, avoid subscribing to everything everywhere — subscribe only to what the current view needs and clean up on unmount.

#### 3.7.5 Frontend Implementation Pattern

```typescript
// hooks/useInvoiceProgress.ts
export function useInvoiceProgress(invoiceIds: string[]) {
  const [invoices, setInvoices] = useState<Map<string, InvoiceStatus>>(new Map())
  const supabase = useSupabaseClient()

  useEffect(() => {
    if (!invoiceIds.length) return

    // Initial fetch
    supabase
      .from('invoices')
      .select('id, status, processing_stage, error_message, original_filename')
      .in('id', invoiceIds)
      .then(({ data }) => {
        setInvoices(new Map(data?.map(inv => [inv.id, inv]) ?? []))
      })

    // Real-time subscription
    const channel = supabase
      .channel(`progress-${invoiceIds.slice(0, 3).join('-')}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'invoices',
          filter: `id=in.(${invoiceIds.join(',')})`
        },
        (payload) => {
          setInvoices(prev => new Map(prev).set(payload.new.id, payload.new))
        }
      )
      .subscribe()

    // Cleanup on unmount
    return () => { supabase.removeChannel(channel) }
  }, [invoiceIds.join(','), supabase])

  return invoices
}
```

Usage in component:
```typescript
function UploadProgress({ invoiceIds }: { invoiceIds: string[] }) {
  const invoices = useInvoiceProgress(invoiceIds)

  return (
    <div className="space-y-2">
      {invoiceIds.map(id => {
        const inv = invoices.get(id)
        return (
          <div key={id} className="flex items-center gap-3">
            <StatusIcon status={inv?.status} />
            <span className="truncate">{inv?.original_filename}</span>
            <StatusLabel status={inv?.status} stage={inv?.processing_stage} />
          </div>
        )
      })}
    </div>
  )
}
```

### 3.8 Invoice Status Flow (8 States)

```
[uploaded] --> [queued] --> [processing] --> [ready_for_review] --> [approved] --> [exported]
                                  |
                                  +--> [failed]
                                  |
                                  +--> [cancelled]
```

| Status (API) | Description |
|-------------|-------------|
| **uploaded** | File received (via web upload or email) |
| **queued** | In processing queue, waiting for pipeline slot |
| **processing** | OCR + AI extraction + classification in progress |
| **ready_for_review** | Processing complete; awaiting user review/approval. Can include a "review recommended" warning if extracted totals mismatch invoice totals |
| **failed** | AI extraction failed or confidence too low; requires manual intervention |
| **cancelled** | User removed the invoice during processing; no downstream export action |
| **approved** | User has reviewed and confirmed the extracted data |
| **exported** | Data has been exported to the client's cloud spreadsheet |

### 3.9 Deployment Topology

#### 3.9.1 Component Overview

| Component | Platform | Characteristics |
|-----------|----------|-----------------|
| **Next.js Frontend** | Vercel | Static + SSR, globally distributed CDN, serverless functions |
| **FastAPI Backend** | GCP Cloud Run | Compute-heavy AI pipeline, auto-scales 0→N, request-driven billing |
| **Database + Auth + Storage + Real-time** | Supabase | Managed PostgreSQL, included services, regional |
| **Email Polling Trigger** | GCP Cloud Scheduler | Managed cron, sends HTTP requests on schedule |
| **Job Queue (Production)** | GCP Cloud Tasks | Managed queue with retry semantics |

#### 3.9.2 Architecture Diagram

```
                                    ┌─────────────────────────────────┐
                                    │           VERCEL                │
                                    │                                 │
         Users ───────────────────▶ │  Next.js Frontend               │
         (Browser)                  │  - Static assets (CDN edge)     │
                                    │  - SSR (serverless functions)   │
                                    │                                 │
                                    └───────────┬─────────────────────┘
                                                │
                        ┌───────────────────────┼───────────────────────┐
                        │                       │                       │
                        ▼                       ▼                       │
         ┌──────────────────────┐    ┌─────────────────────┐           │
         │      SUPABASE        │    │   GCP CLOUD RUN     │           │
         │   (Managed)          │    │                     │           │
         │                      │    │  FastAPI Backend    │           │
         │  ┌────────────────┐  │    │  - /api/invoices/*  │           │
         │  │  PostgreSQL    │◀─┼────│  - /internal/*      │           │
         │  │  (Database)    │  │    │  - AI Pipeline      │           │
         │  └────────────────┘  │    │                     │           │
         │                      │    └──────────▲──────────┘           │
         │  ┌────────────────┐  │               │                      │
         │  │  Auth          │◀─┼───────────────┼──────────────────────┘
         │  │  (JWT issuer)  │  │               │
         │  └────────────────┘  │               │
         │                      │    ┌──────────┴──────────┐
         │  ┌────────────────┐  │    │  GCP CLOUD TASKS    │
         │  │  Storage       │◀─┼────│  (Production)       │
         │  │  (PDFs)        │  │    │                     │
         │  └────────────────┘  │    │  POST /internal/    │
         │                      │    │  process/{id}       │
         │  ┌────────────────┐  │    └──────────▲──────────┘
         │  │  Real-time     │──┼──▶            │
         │  │  (WebSocket)   │  │    ┌──────────┴──────────┐
         │  └────────────────┘  │    │ GCP CLOUD SCHEDULER │
         │                      │    │                     │
         └──────────────────────┘    │ Every 5 min:        │
                                     │ POST /internal/     │
                                     │ poll-email          │
                                     └─────────────────────┘
```

#### 3.9.3 Platform Rationale

**Vercel for Frontend**:
- Next.js is built by Vercel — optimal deployment target
- Static assets served from CDN edge nodes globally
- SSR runs in serverless functions, scales automatically
- Preview deployments on every PR
- Zero configuration for Next.js projects

**GCP Cloud Run for Backend**:
- Existing GCP credits available
- Request-driven billing — pay only when processing
- Auto-scales to zero when idle (no cost during quiet periods)
- Auto-scales up under load for batch uploads
- Configurable timeout up to 60 minutes for AI processing
- IAM integration with Cloud Scheduler and Cloud Tasks

**Supabase (Managed)**:
- Hosted Postgres with connection pooling (PgBouncer)
- Auth, Storage, Real-time included — no separate services
- Dashboard for development
- Can self-host later (open source)

**GCP Cloud Scheduler + Cloud Tasks**:
- Native integration with Cloud Run
- Managed — no infrastructure to operate

#### 3.9.4 Environment Configuration

**Vercel (Frontend)**:
```bash
# Supabase connection (public, safe for browser)
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...

# FastAPI backend URL
NEXT_PUBLIC_API_URL=https://your-backend-xxxxx.run.app
```

**Cloud Run (Backend)**:
```bash
# Supabase (server-side, service role key bypasses RLS)
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...

# Database direct connection (for SQLAlchemy if needed)
DATABASE_URL=postgresql://postgres:password@db.your-project.supabase.co:5432/postgres

# AI Services
GEMINI_API_KEY=...
GOOGLE_APPLICATION_CREDENTIALS=/secrets/gcp-credentials.json

# Email (IMAP polling)
EMAIL_USER=invoices@yourdomain.com
EMAIL_PASS=...
IMAP_SERVER=imap.gmail.com
SMTP_SERVER=smtp.gmail.com

# Cloud Run URL (for OIDC token verification)
CLOUD_RUN_URL=https://your-backend-xxxxx.run.app

# Environment
APP_ENV=production
```

#### 3.9.5 Cloud Run Configuration

```yaml
service: invoice-intelligence-api
region: us-central1

scaling:
  min_instances: 0      # Scale to zero when idle
  max_instances: 10     # Cost ceiling (adjust based on load)

resources:
  cpu: 2                # AI processing is CPU-intensive
  memory: 2Gi           # Gemini client + PDF processing needs memory

timeout: 300s           # 5 minutes for MVP (BackgroundTasks)
                        # Increase to 900s+ for Cloud Tasks production

concurrency: 4          # Requests per instance (processing is heavy)
```

**Configuration rationale**:
- `min_instances: 0` — No cost when idle. Cold start (~2-5s) acceptable.
- `max_instances: 10` — 10 instances × 4 concurrency = 40 simultaneous jobs. Adjust based on volume.
- `cpu: 2, memory: 2Gi` — AI processing is resource-intensive (PyMuPDF, Pillow, Gemini client).
- `timeout: 300s` — 5 minutes covers most invoice processing.
- `concurrency: 4` — Lower than default (80) because invoice processing is CPU-heavy.

#### 3.9.6 Internal Endpoint Security (IAM-based)

The `/internal/*` endpoints are called by Cloud Scheduler and Cloud Tasks, not by users. Security uses Google-signed OIDC tokens verified by the backend.

**How it works**:
1. Cloud Scheduler/Tasks use a service account with `roles/run.invoker` permission
2. They include a Google-signed OIDC token in the Authorization header
3. FastAPI middleware verifies the token is signed by Google and intended for this service

**FastAPI middleware**:
```python
from google.auth.transport import requests
from google.oauth2 import id_token

@app.middleware("http")
async def verify_internal_requests(request: Request, call_next):
    if request.url.path.startswith("/internal/"):
        auth_header = request.headers.get("Authorization")
        if not auth_header or not auth_header.startswith("Bearer "):
            raise HTTPException(401, "Missing authorization")

        token = auth_header.split(" ")[1]
        try:
            id_token.verify_oauth2_token(
                token,
                requests.Request(),
                audience=os.getenv("CLOUD_RUN_URL")
            )
        except Exception:
            raise HTTPException(403, "Invalid token")

    return await call_next(request)
```

**Cloud Scheduler job creation**:
```bash
gcloud scheduler jobs create http poll-invoices-email \
  --location=us-central1 \
  --schedule="*/5 * * * *" \
  --uri="https://your-backend-xxxxx.run.app/internal/poll-email" \
  --http-method=POST \
  --oidc-service-account-email=cloud-scheduler@your-project.iam.gserviceaccount.com \
  --oidc-token-audience="https://your-backend-xxxxx.run.app"
```

**Cloud Tasks queue creation**:
```bash
gcloud tasks queues create invoice-processing \
  --location=us-central1 \
  --max-dispatches-per-second=10 \
  --max-concurrent-dispatches=10 \
  --max-attempts=3 \
  --min-backoff=10s \
  --max-backoff=300s
```

#### 3.9.7 Network Flow Summary

| Flow | Path | Auth |
|------|------|------|
| User loads app | Browser → Vercel CDN | None (public) |
| User signs in | Browser → Clerk | Clerk session / OAuth |
| Frontend reads data | Browser → Supabase PostgREST | Clerk-backed JWT + RLS |
| Frontend uploads invoice | Browser → Cloud Run `/api/invoices/upload` | Clerk-authenticated app context |
| Frontend subscribes to updates | Browser → Supabase Real-time | Clerk-backed JWT (WebSocket) |
| Email polling | Cloud Scheduler → Cloud Run `/internal/poll-email` | OIDC token (IAM) |
| Invoice processing | Cloud Tasks → Cloud Run `/internal/process/{id}` | OIDC token (IAM) |
| Backend reads/writes data | Cloud Run → Supabase | Service role key |
| Backend reads PDFs | Cloud Run → Supabase Storage | Service role key |
| Backend calls AI | Cloud Run → Google Vision / Gemini | API keys |

#### 3.9.8 Cost Estimation (MVP)

| Service | Free Tier | Estimated MVP Cost |
|---------|-----------|-------------------|
| **Vercel** (Frontend) | 100GB bandwidth, unlimited deploys | $0 (free tier) |
| **Supabase** (DB/Auth/Storage) | 500MB DB, 1GB storage, 50K auth users | $0-25/mo |
| **Cloud Run** (Backend) | 2M requests, 360K vCPU-seconds | $0-20/mo |
| **Cloud Scheduler** | 3 free jobs | $0 |
| **Cloud Tasks** | 1M free operations/month | $0 |
| **Google Vision** | 1K free units/month | ~$1.50/1K invoices |
| **Gemini** | Generous free tier | ~$0.50/1K invoices |

**Total estimated MVP cost: $0-50/month** depending on volume. Costs scale with usage, not capacity.

#### 3.9.9 Deployment Pipeline

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   GitHub    │────▶│  GitHub     │────▶│  Vercel     │  (Frontend - automatic)
│   Push      │     │  Actions    │     │  Deploy     │
└─────────────┘     │             │     └─────────────┘
                    │  - Lint     │
                    │  - Type     │     ┌─────────────┐
                    │  - Test     │────▶│  Cloud Run  │  (Backend - via Actions)
                    │  - Build    │     │  Deploy     │
                    └─────────────┘     └─────────────┘
```

**Frontend**: Vercel auto-deploys on push to `main`, preview deploys on PRs.

**Workers**: GitHub Actions builds Docker image, pushes to Artifact Registry, deploys to Cloud Run.

```yaml
# .github/workflows/deploy-workers.yml
name: Deploy Workers

on:
  push:
    branches: [main]
    paths: ['worker-invoice-processor/**']

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: google-github-actions/auth@v2
        with:
          credentials_json: ${{ secrets.GCP_SA_KEY }}

      - uses: google-github-actions/setup-gcloud@v2

      - name: Build and push
        run: |
          gcloud builds submit worker-invoice-processor/ \
            --tag gcr.io/${{ vars.GCP_PROJECT_ID }}/invoice-api:${{ github.sha }}

      - name: Deploy to Cloud Run
        run: |
          gcloud run deploy invoice-api \
            --image gcr.io/${{ vars.GCP_PROJECT_ID }}/invoice-api:${{ github.sha }} \
            --region us-central1 \
            --platform managed
```

---

## 4. MVP Scope (v1)

### 4.1 In Scope (7 Figma Pages)

| # | Page | Description |
|---|------|-------------|
| 1 | **Dashboard** | Main landing; overview stats, recent invoices, quick upload action |
| 2 | **All Invoices** | Searchable/filterable table of all invoices with status column |
| 5 | **Upload Invoices** | Drag-and-drop modal for manual file upload (PDF) |
| 6 | **Processing History** | Timeline/log of all processing runs with success/failure |
| 8 | **General Settings** | Organization info, branding, preferences |
| 9 | **Vendor Rules** | Vendor field mappings + category overrides |
| 10 | **Notifications and Security** | Auth flows (login/logout via Clerk) |

### 4.2 Deferred to v2+

| # | Page/Feature | Reason |
|---|------|--------|
| 3 | **Settings** (parent) | General Settings page covers MVP needs |
| 4 | **Email Inbox** | Email polling works in background; dedicated UI comes later |
| 7 | **Connected Sales Sheet Authentication** | R365/InfoSync OAuth integration is complex; cloud Excel export covers MVP |
| — | **Embedded Spreadsheet View** | Dashboard spreadsheet editing for data manipulation deferred to V2 if too complex for MVP (confirmed Feb 7) |

### 4.3 MVP User Journey

1. **Sign in** via Clerk (Google or Microsoft SSO)
2. **Land on Dashboard** — see stats (invoices processed today, pending review, total time saved)
3. **Upload invoices** — drag-and-drop PDFs into the upload modal (1 or batch of 20+)
4. **Watch progress** — each file gets its own status card. Upload queue state comes from `POST /api/invoices/upload`, then the UI polls `GET /api/invoices/{id}/status` every 2 seconds until a terminal state (`ready_for_review`, `failed`, `approved`, `exported`, `cancelled`).
5. **Review results** — side-by-side view: original PDF on left, editable invoice data on right, plus explicit save state text (`Unsaved changes`, `Saving changes...`, `All changes saved`, `Save failed`).
6. **Make corrections** — metadata and line-item edits are staged locally and persisted together via `Save Changes` so both payloads stay in sync.
7. **Approve** — click "Approve" to confirm the data
8. **Export** — download as Excel file, or push to connected cloud spreadsheet
9. **View history** — see all past processing runs in Processing History

### 4.4 MVP Ingestion Paths

Two ways invoices enter the system:

1. **Web Upload (primary)**: User drags-and-drops PDF files via the Upload Invoices page
2. **Email Polling (background)**: IMAP polling every 5 minutes for "Invoice Upload" emails with PDF attachments. These appear in the All Invoices table automatically

### 4.5 MVP Data Output

Two export options:

1. **Downloadable Excel file**: Generated .xlsx with standardized columns (vendor name, invoice ID, qty, item name, category, subcategory, price). User downloads from the dashboard
2. **Cloud Excel (OneDrive/Google Sheets)**: Push to admin-configured destination(s). First export writes invoice rows; correction re-exports should overwrite the existing row for that invoice (idempotent sync), not append duplicates

#### 4.5.1 Corporate Spreadsheet Structure

The export target is a **corporate master spreadsheet** that consolidates all restaurant location data:

- Each restaurant location gets its own **tab** (e.g., "Twin Peaks - Frisco TX", "Twin Peaks - Plano TX")
- A **final consolidation tab** aggregates data across all locations for a company-wide P&L overview
- The spreadsheet contains **all invoices** (not just one per export) — data accumulates over time, typically on a weekly cadence
- Items from a single invoice are **distributed to the relevant fields** in the spreadsheet (e.g., chicken → poultry section, shrimp → seafood section, tequila → liquor section)
- **Metadata standardization** across all invoices is required so the corporate spreadsheet can produce complex reports

#### 4.5.2 Scope Boundary

OAISIS translates invoice data accurately into the client's Excel fields. **We do not build or manage**:
- Pivot tables
- P&L reports
- Complex spreadsheet protocols or formulas
- Consolidation logic within the spreadsheet itself

The client owns and manages their spreadsheet structure. Our job is to populate the correct fields accurately.

---

## 5. Epics & User Stories

### EPIC 1: User Authentication [HIGH PRIORITY]

> SSO login for secure, easy access and auditing

| ID | Type | Story | Priority |
|----|------|-------|----------|
| AUTH-1 | Epic | Implement user authentication flow (sign in/sign out) | High |
| AUTH-2 | Epic | SSO login for secure, easy access and auditing | High |
| AUTH-3 | Story | As a user, I want to easily sign in and out of the I.I. app | High |

**Implementation approach**: Clerk + Supabase. Clerk handles user-facing auth flows and identity lifecycle; Supabase remains the database, storage, and RLS layer. Sync Clerk users to the application `users` table for org/location/role resolution. Open-signup and self-serve provisioning are planned, but some environments still use pre-provisioned app users today.

**Tasks**:
- [ ] Finalize Clerk configuration for local, beta, and production environments
- [ ] Finalize Clerk webhook provisioning/linking behavior for the intended onboarding model
- [ ] Build sign-in page (Figma page 10 reference)
- [ ] Build sign-out flow
- [ ] Sync Clerk users to PostgreSQL `users` table (webhook, middleware, or equivalent provisioning path)
- [ ] Implement protected routes (middleware) in Next.js
- [ ] Set up role-based access via `users.role`, `location_id`, and RLS/app authz
- [ ] Build/maintain server auth middleware compatible with Clerk-backed Supabase access

### EPIC 2: Dashboard & Core UI [HIGH PRIORITY]

> Simple UI that allows users to upload files and view results

| ID | Type | Story | Priority |
|----|------|-------|----------|
| DASH-1 | Epic | Simple UI: connect to provider + upload files through I.I. agent | High |
| DASH-2 | Epic | UI that shows where spreadsheet data is populated and sorted | High |
| DASH-3 | Story | Drag-and-drop invoices to modal for easy upload | High |
| DASH-4 | Story | Visual confirmation that the job is done | High |
| DASH-5 | Story | Make corrections in-line (no switching to Excel/R365) | Medium |
| DASH-6 | Story | See organization info and logo/branding in dashboard | Low |
| DASH-7 | Epic | Accept .jpeg, .jpg files (in addition to .xlsx, .csv, .pdf) | Low |

**Tasks**:
- [ ] Set up Next.js App Router project with TypeScript
- [ ] Set up Tailwind CSS + component library (shadcn/ui recommended)
- [ ] Build app layout (sidebar navigation, header, content area)
- [ ] Build Dashboard page (Figma page 1)
  - [ ] Stats cards: invoices processed today, pending review, total time saved
  - [ ] Recent invoices list with status badges
  - [ ] Quick upload action button
- [ ] Build Upload Invoices modal (Figma page 5)
  - [ ] Drag-and-drop zone with file type validation (.pdf for MVP)
  - [ ] Batch upload support (multiple files at once)
  - [ ] Per-file progress bar during processing
  - [ ] File size validation and error messages
- [ ] Build All Invoices page (Figma page 2)
  - [ ] Searchable table (vendor name, invoice #, date, amount, status)
  - [ ] Filter by status (all 8 states), date range, vendor
  - [ ] Sort by any column
  - [ ] Click row to open invoice detail/review view
- [ ] Build Invoice Review View
  - [ ] Side-by-side layout: PDF viewer (left) + editable data table (right)
  - [ ] Confidence highlighting: low-confidence fields in yellow/red
  - [ ] Inline editing for all extracted fields
  - [ ] "Approve" button to confirm data
  - [ ] "Export to Excel" button (download) and "Push to Sheet" button (cloud)
- [ ] Build processing status system
  - [ ] Real-time status updates (polling or WebSocket)
  - [ ] Status progression through 8 states
  - [ ] Success/failure toast notifications
  - [ ] Batch progress view
- [ ] Build REST API endpoints in FastAPI
  - [ ] `POST /api/invoices/upload` — accept file upload, trigger pipeline
  - [ ] `GET /api/invoices` — list all invoices with filters
  - [ ] `GET /api/invoices/{id}` — get invoice detail with line items
  - [ ] `PUT /api/invoices/{id}` — update invoice data (corrections)
  - [ ] `POST /api/invoices/{id}/approve` — mark as approved
  - [ ] `POST /api/invoices/{id}/export` — trigger Excel export
  - [ ] `GET /api/invoices/{id}/status` — get processing status
  - [ ] `GET /api/dashboard/stats` — dashboard summary stats

### EPIC 3: Processing History & Audit [MEDIUM PRIORITY]

> Timeline of all processing runs

| ID | Type | Story | Priority |
|----|------|-------|----------|
| RPT-1 | Epic | DocuSign-style audit log | Medium |

**Tasks**:
- [ ] Build Processing History page (Figma page 6)
  - [ ] Timeline view of all processing runs
  - [ ] Filter by date, status, vendor
  - [ ] Click to expand details per run (files processed, successes, failures)
- [ ] Design audit log schema in PostgreSQL
  - [ ] `audit_logs` table: user_id, action, resource_type, resource_id, timestamp, metadata
  - [ ] Record events: upload, processing_start, processing_complete, review, correction, approval, export
- [ ] Implement audit event recording in FastAPI middleware
- [ ] Build audit detail viewer (per-invoice history)
- [ ] `GET /api/processing-history` — paginated list of processing runs
- [ ] `GET /api/invoices/{id}/audit` — audit trail for specific invoice

### EPIC 4: Settings & Configuration [MEDIUM PRIORITY]

> General settings and vendor rules

**Tasks**:
- [ ] Build General Settings page (Figma page 8)
  - [ ] Organization name and logo upload
  - [ ] Default export preferences (download vs cloud sheet)
  - [ ] Cloud sheet connection (OneDrive/Google Sheets URL + auth)
  - [ ] Notification preferences
- [ ] Build Vendor Rules page (Figma page 9)
  - [ ] List of configured vendors
  - [ ] Per-vendor field mappings (map vendor column names to standard fields)
  - [ ] Per-vendor category overrides (override AI for known items)
  - [ ] Add/edit/delete vendor rules
  - [ ] Approved vendor email addresses (for email ingestion filtering)
- [ ] Design vendor rules schema in PostgreSQL
  - [ ] `vendor_rules` table: org_id, vendor_name, field_mappings (JSONB), category_overrides (JSONB), email_patterns
- [ ] Build REST API endpoints
  - [ ] `GET/PUT /api/settings` — organization settings
  - [ ] `GET/POST/PUT/DELETE /api/vendor-rules` — CRUD for vendor rules
- [ ] Integrate vendor rules into processing pipeline
  - [ ] Apply field mappings before AI extraction
  - [ ] Apply category overrides after AI classification

### EPIC 5: Admin Portal [MEDIUM PRIORITY — Partial in v1]

> Location management and stats

| ID | Type | Story | Priority |
|----|------|-------|----------|
| ADMIN-1 | Epic | Admin panel with location management | Medium |
| ADMIN-2 | Story | See a list of all deployed locations | Medium |
| ADMIN-3 | Story | Add/remove locations | Medium |
| ADMIN-4 | Story | See stats: total locations, time saved MTD/YTD | Medium |

**Tasks** (partial in v1, full in v2):
- [ ] Design multi-tenant data model in PostgreSQL
  - [ ] `organizations` table: id, name, logo_url, settings
  - [ ] `locations` table: id, org_id, name, address, status
  - [ ] `users` table: id, org_id, location_id, clerk_user_id, role
- [ ] Build basic admin stats in Dashboard (total invoices, time saved)
- [ ] Defer full location CRUD and multi-location management to v2

### EPIC 6: API Integration — R365/InfoSync [DEFERRED to v2]

> Connect Invoice Intelligence to accounting platforms

| ID | Type | Story | Priority |
|----|------|-------|----------|
| API-1 | Epic | Connect to R365 or InfoSync account | Low |

**Open question**: Is this admin-managed or user-managed? (per Notion)

**Deferred tasks**:
- [ ] Research R365 API authentication and endpoints
- [ ] Research InfoSync API authentication and endpoints
- [ ] Build Connected Sales Sheet Authentication page (Figma page 7)
- [ ] Implement OAuth flows
- [ ] Build data mapping layer
- [ ] Enable one-click push to connected account

---

## 6. Detailed Feature Specifications

### 6.1 Invoice Upload Flow

**Trigger**: User clicks "Upload" button on Dashboard or navigates to Upload page

**Behavior**:
1. Upload modal opens with drag-and-drop zone
2. User drops 1-N PDF files (or clicks to browse).
3. Files are validated client-side (type `.pdf`, size `<=10MB` each, max `20` valid files).
4. Frontend submits multipart form to `POST /api/invoices/upload`.
5. Upload response includes compatibility fields (`uploaded`, `invoiceIds`) and deterministic per-file `results[]` for partial success handling.
6. Frontend renders per-file progress cards immediately from `results[]` (`queued` or `failed` with reason).
7. For each queued file with an `invoiceId`, frontend polls `GET /api/invoices/{id}/status` every 2 seconds.
8. Polling stops per file on terminal status or when polling fails/times out, with a visible fallback message instructing user to open the invoice for latest state.
9. User clicks any completed file to open the Review view.

### 6.2 API Contracts (Frontend ↔ Backend)

**Canonical Statuses** (used across UI + API):
`uploaded`, `queued`, `processing`, `ready_for_review`, `failed`, `cancelled`, `approved`, `exported`.

**Upload contract used by frontend BFF** (`POST /api/invoices/upload`):

```json
{
  "uploaded": 2,
  "invoiceIds": ["uuid-1", "uuid-2"],
  "results": [
    { "fileName": "a.pdf", "invoiceId": "uuid-1", "status": "queued" },
    { "fileName": "b.pdf", "status": "failed", "error": "Invalid PDF" }
  ]
}
```

- `uploaded` + `invoiceIds` are retained for backward compatibility.
- `results[]` is the source of truth for per-file status/error rendering.

**Status polling contract used by frontend BFF** (`GET /api/invoices/{id}/status`):

```json
{
  "id": "uuid-1",
  "status": "processing",
  "progress": 65,
  "processing_stage": "ocr",
  "error_message": null,
  "updated_at": "2026-02-16T10:15:00.000Z"
}
```

See `docs/api-contracts.md` for full endpoint payload details and examples.

### 6.3 Invoice Review Persistence + Save Lifecycle (Implemented 2026-02-16)

- Review page uses a single draft state owner (`InvoiceReviewClient`) for metadata + line items.
- Editing either section moves save state to `Unsaved changes`; save button persists all edited metadata fields and full `line_items` in one `PUT /api/invoices/{id}` call.
- Save lifecycle is explicit in UI: `Unsaved changes` -> `Saving changes...` -> `All changes saved` (or `Save failed` with backend error message).
- `Approve`, `Export`, `Reject`, and `Retry` actions remain on the action bar and are unaffected by save-lifecycle state.
- Saved updates preserve line-item edits for refresh/next render and mark metadata with `line_items_edited: true` for auditability.

### 6.4 Invoice Review & Approval Flow

**Purpose**: Human verification is the critical step that ensures accuracy. The dashboard exists so a human can verify the OCR results before data reaches the client's spreadsheets. This removes friction for both restaurant managers and corporate accountants.

**Trigger**: User clicks an invoice in `ready_for_review` status

**Layout**: Side-by-side view (MVP)
- **Left panel**: PDF viewer (embedded PDF renderer, paginated)
- **Right panel**: Editable data table
- **V2 upgrade**: Embedded spreadsheet view replacing the data table for richer editing (see §4.2)

**Data table structure**:
- **Metadata section**: Invoice #, date, due date, vendor name, vendor address, customer info, subtotal, tax, total
- **Line items table**: qty, pack, size, unit, description, code, unit_price, extended_price, category, account, subAccount
- Low-confidence fields highlighted in yellow (< 80% confidence) or red (< 50%)
- All fields are editable inline (click to edit)

**Actions**:
- "Approve" — sets status to `approved`, records audit event
- "Download Excel" — generates .xlsx and triggers browser download
- "Push to Sheet" — sends data to connected cloud spreadsheet, sets status to `exported`
- Post-export corrections are allowed: invoices in `exported` can be edited and re-exported.
- Re-export is idempotent at the invoice record level: the same invoice record is updated (`exported_at` refreshed) rather than creating duplicate invoice rows.
- "Reject" — sends back to `failed` with optional note

### 6.5 Error Handling & Retry Flow

**When AI extraction fails**:
1. First attempt: Standard Gemini extraction with current prompts
2. Retry: Enhanced prompts (more context, different temperature settings)
3. If retry fails: Mark invoice as `failed`
4. User sees the original PDF and an empty/partially-filled form
5. User can manually enter data or re-upload a cleaner scan
6. System notifies user of failure (in-app notification + optional email)

### 6.6 Batch Processing

**Maximum batch size**: 20 invoices per user per upload. This represents the ideal optimization threshold (confirmed Feb 7, 2026).

**When user uploads up to 20 files at once**:
1. All files enter `uploaded` state simultaneously
2. Backend processes files in parallel (ThreadPoolExecutor, configurable concurrency)
3. Frontend shows a batch progress view:
   - Total files: N (max 20)
   - Completed: X / N
   - Per-file status cards with individual progress
4. As each file completes, its status updates independently (to `ready_for_review` or `failed`)
5. User can review completed invoices while others are still processing

### 6.7 Cloud Excel Export

**Target**: Client's existing shared OneDrive workbook or Google Sheet

**Standardized columns** (all vendors write to the same sheet):
- vendor_name, invoice_id, invoice_date, quantity, item_name, category, subcategory, unit_price, extended_price

**Spreadsheet structure** (per §4.5.1):
- One tab per restaurant location
- Final consolidation tab for company-wide overview
- All invoices accumulate in the spreadsheet (typically weekly cadence)
- Line items are distributed to the correct category sections/columns within the location's tab
- Required metadata must be standardized across all invoices for client reporting needs

**Connection setup** (in General Settings):
1. User provides the URL/ID of their cloud spreadsheet
2. System authenticates via Microsoft Graph API (OneDrive) or Google Sheets API
3. System detects existing columns and maps them
4. On "Push to Sheet", data is written to the correct location tab
5. Items from a single invoice are distributed to the relevant fields (e.g., poultry, seafood, liquor sections)

### 6.8 Vendor Rules Engine

**Purpose**: Override AI behavior for known vendors

**Field Mappings** (per vendor):
- Map vendor-specific column names to standard fields
- Example: Sysco "Ext Price" -> "extended_price", "Cs/Pk" -> "pack"

**Category Overrides** (per vendor):
- Force specific items to fixed categories
- Example: "Sysco item code 12345 = COS-SEAFOOD always"

**Approved Emails** (per vendor):
- List of email addresses this vendor sends invoices from
- Used for email filtering during IMAP polling

---

## 7. Backend Bug Fix Sprint (Phase 0) — COMPLETED 2026-01-31

The original legacy pipeline blockers were fixed and the pipeline became runnable. This section is historical context, not the current source of truth for worker behavior.

### 7.1 Critical Fixes — All 10 resolved

| # | File | Line | Change | Status |
|---|------|------|--------|--------|
| 1 | `services/processor.py` | 73 | `!` -> `not` | Done |
| 2 | `services/processor.py` | 11 | Added `from Vendor_Processing.preprocessor import validate_invoice_data` | Done |
| 3 | `services/processor.py` | 105 | `uid = str(ins_id)` (removed `.uuid4()`) | Done |
| 4 | `services/processor.py` | 98 | Added `output_excel` path as 3rd argument to `write_invoice_files` | Done |
| 5 | `scheduler/jobs.py` | 26,28,54 | Prefixed with `mail.` module reference | Done |
| 6 | `scheduler/jobs.py` | 4 | Added `import concurrent.futures` | Done |
| 7 | `services/processor.py` | 34 | `list(cl.values())` for classification | Done |
| 8 | `db/store_metadata.py` | all | Removed duplicate definition, added `import os, logging` | Done |
| 9 | `api/dl_api_client.py` | 94-95 | Replaced empty values with `None` | Done |
| 10 | `.env.example` | — | Standardized DB env vars for PostgreSQL (matches `db/connection.py`) | Done |

### 7.2 Test Infrastructure — Partial

- [ ] Fix test import paths to match actual package layout
- [x] Add `pytest.ini` or `setup.cfg` for test configuration — `pyproject.toml [tool.pytest]` added
- [x] Remove live external API calls from tests (Gemini stubbed; OCR mocked in unit tests)
- [ ] Verify all 10 test files in `tests/` pass
- [ ] Run end-to-end pipeline test with a sample invoice PDF

### 7.3 New Backend API Layer — COMPLETED 2026-01-31

REST endpoints created in `api/routes/` with FastAPI routers, wired into `app.py` with CORS middleware:

- [x] Create `api/routes/` directory with FastAPI routers
- [x] `POST /api/v1/invoices/upload` — accept multipart file upload
- [x] `GET /api/v1/invoices` — list invoices (paginated, filterable)
- [x] `GET /api/v1/invoices/{id}` — get invoice detail
- [x] `PUT /api/v1/invoices/{id}` — update extracted data
- [x] `POST /api/v1/invoices/{id}/approve` — approve invoice
- [x] `POST /api/v1/invoices/{id}/export` — export to Excel
- [x] `GET /api/v1/invoices/{id}/status` — get processing status
- [x] `GET /api/v1/dashboard/stats` — dashboard metrics
- [x] `GET /api/v1/processing-history` — processing run history
- [x] `GET /api/v1/health` — health check endpoint
- [ ] CRUD endpoints for vendor rules and settings

**Legacy alias:** `/api/...` remains temporarily available for one release and is marked deprecated.

### 7.4 Project Infrastructure — COMPLETED 2026-01-31

Additional foundation work completed alongside Phase 0:

- [x] Fixed `requirements.txt` corrupt UTF-16 encoding → clean UTF-8
- [x] Comprehensive `.gitignore` (Python, Node.js, IDE, OS patterns)
- [x] `pyproject.toml` with project metadata + pytest/ruff/mypy config
- [x] `.env.example` expanded for full stack (PostgreSQL, Gemini, Auth placeholders)
- [x] Next.js 16 frontend initialized (`frontend/`) with App Router, TypeScript, Tailwind v4, shadcn/ui
- [x] Dashboard layout with sidebar navigation and stub pages for all 7 MVP routes
- [x] GitHub Actions CI pipeline (`.github/workflows/ci.yml`) for backend + frontend

---

## 8. Implementation Roadmap

### Target: Client Demo Feb 14, MVP Launch Feb 21, 2026

**Client Demo Deadline**: Feb 14, 2026 — solidly functioning tool ready for client presentation. This is the hard target: core flow must work end-to-end.

**MVP Launch**: Feb 21, 2026 — polished, tested MVP with remaining P1/P2 features.

**Timeline**: 3 weeks (Feb 3 - Feb 21, 2026)
**Working days**: ~14 days (excluding weekends)

The **Feb 14 demo** must demonstrate the core value prop: **upload a PDF invoice → AI extracts data → human reviews → export to Excel**. Everything else is secondary. The remaining week (Feb 17-21) is for polish, edge cases, and secondary features.

### Agent Delivery References

- Workflow runbook: `docs/delivery-workflow.md`
- Issue template: `docs/issue-template.md`

---

### MVP Scope (Must Ship by Feb 21)

| Feature | Priority | Status |
|---------|----------|--------|
| Sign in / sign out (Clerk) | P0 | Runtime exists; onboarding model still being finalized |
| Dashboard with stats | P0 | Implemented (canonical stats + hardened query paths, 2026-02-16) |
| Upload invoices (drag-drop, batch) | P0 | Not started |
| AI processing pipeline (OCR → Gemini → classify) | P0 | Backend exists, needs Supabase integration |
| Real-time processing status | P0 | Not started |
| All Invoices table with filters | P0 | Not started |
| Invoice review view (PDF + extracted data) | P0 | Not started |
| Inline editing of extracted data | P0 | Not started |
| Approve workflow | P0 | Not started |
| Excel download export | P0 | Not started |
| Basic validation (total matching) | P1 | Not started |
| Duplicate detection (warning only) | P2 | Not started |
| Vendor rules (basic) | P2 | Not started |
| Processing history page | P2 | Implemented (deterministic pagination/filter query path, 2026-02-16) |
| Cloud sheet export (Google Sheets) | P2 | Not started |

**Deferred to post-demo (Feb 14-21):**
- Vendor rules (basic)
- Processing history page
- Cloud sheet export (Google Sheets)
- Basic validation (total matching)
- Duplicate detection (warning only)

**Deferred to post-MVP (Feb 21+):**
- Email/Gmail integration (folder polling)
- Settings page (org branding, preferences)
- Audit log UI
- Notifications (email on failure)
- Multi-location data isolation
- Onboarding walkthrough
- Embedded spreadsheet view in dashboard (V2)

---

### Week 1: Feb 3-9 — Foundation & Core Upload

**Goal**: User can sign in, upload invoices, and see them process.

| Day | Focus | Deliverables |
|-----|-------|--------------|
| Mon Feb 3 | Supabase setup | Create Supabase project, apply schema (orgs, users, invoices, line_items), configure Auth, Storage bucket for PDFs |
| Tue Feb 4 | Auth integration | Clerk in Next.js, protected routes, sign-in/sign-out UI |
| Wed Feb 5 | Backend migration | Migrate FastAPI from MongoDB to Supabase Postgres, update db functions, deploy to Cloud Run |
| Thu Feb 6 | Upload flow (frontend) | Upload modal with drag-drop, file validation, call backend API, show upload progress |
| Fri Feb 7 | Upload flow (backend) | Save PDFs to Supabase Storage, create invoice records, trigger BackgroundTasks processing |
| Sat-Sun | Buffer / catch-up | |

**Week 1 Milestone**: User can sign in, upload a PDF, see it saved in the system.

---

### Week 2: Feb 10-16 — Processing & Review

**Goal**: Uploaded invoices process through AI pipeline, user can review and edit results.

| Day | Focus | Deliverables |
|-----|-------|--------------|
| Mon Feb 10 | Processing pipeline | Connect existing AI pipeline to Supabase, status updates at each stage, real-time subscriptions |
| Tue Feb 11 | Dashboard | Dashboard page with stats (total, pending, approved, failed), recent invoices list |
| Wed Feb 12 | All Invoices table | Filterable/sortable table, status badges, click to open detail |
| Thu Feb 13 | Invoice review view | Side-by-side layout: PDF viewer (left) + extracted data table (right) |
| Fri Feb 14 | Inline editing | Edit any field, save changes, show correction history |
| Sat-Sun | Buffer / catch-up | |

**Week 2 Milestone / CLIENT DEMO (Feb 14)**: Full flow works — upload → process → review → edit → export to Excel. Tool must be solidly functioning for client presentation. One week of prep time follows before full implementation.

---

### Week 3: Feb 17-21 — Export, Polish & Launch

**Goal**: Complete the MVP loop with export, fix bugs, deploy to production.

| Day | Focus | Deliverables |
|-----|-------|--------------|
| Mon Feb 17 | Approve & Export | Approve button, Excel download generation, status transition to "exported" |
| Tue Feb 18 | Validation & edge cases | Total validation (flag mismatches), duplicate detection (warning), error states |
| Wed Feb 19 | Polish & bugs | UI polish, loading states, error handling, mobile responsiveness basics |
| Thu Feb 20 | Testing & fixes | End-to-end testing, bug fixes, Sentry error monitoring setup |
| Fri Feb 21 | **Launch** | Final deploy, smoke test, MVP live |

**Week 3 Milestone**: MVP launched. User can upload → process → review → approve → download Excel.

---

### Risk Mitigation

| Risk | Mitigation |
|------|------------|
| Auth/onboarding takes longer than expected | Keep Clerk as the runtime auth layer, but ship pre-provisioned or beta-only access until webhook-driven open sign-up is verified end-to-end |
| AI pipeline integration issues | Pipeline already works — focus on Supabase integration, not AI changes |
| PDF viewer complexity | Use react-pdf or iframe embed — don't build custom viewer |
| Scope creep | Ruthlessly cut P2 features if behind. Core loop (upload → review → export) is all that matters for Feb 14 demo |
| Cloud Run deployment issues | Deploy backend early (Day 3), iterate from there |
| Feb 14 demo deadline | Core flow (upload → process → review → export) must work end-to-end by Feb 14. All secondary features (vendor rules, processing history, settings) are post-demo |
| Previous pipeline limitations | Original demo system not enterprise-grade. Evaluate and adapt existing pipeline code — do not assume it works as-is |

---

### Post-MVP Roadmap (Feb 22+)

**Week 4-5: Hardening**
- Cloud sheet export (Google Sheets integration)
- Vendor rules page and pipeline integration
- Processing history page
- Email notifications on failure
- Settings page

**Week 6+: Growth Features**
- Gmail/Outlook folder polling integration
- Multi-location data isolation
- Onboarding walkthrough
- Audit log UI
- Bulk operations (approve, export, delete)
- Custom category taxonomy per org

---

### Completed Work (Phase 0)

- [x] Fix all 10 backend bugs — **Done 2026-01-31**
- [x] Create REST API layer in FastAPI — **Done 2026-01-31**
- [x] Set up Next.js App Router project — **Done 2026-01-31**
- [x] Set up CI pipeline (GitHub Actions) — **Done 2026-01-31**

---

## 9. Technical Decisions (Finalized)

| Decision | Choice | Status | Rationale |
|----------|--------|--------|-----------|
| **BaaS Platform** | Supabase | **Finalized** | PostgreSQL-based, native RLS for multi-tenancy, real-time subscriptions, file storage, no vendor lock-in. Evaluated Convex — rejected due to document-store limitations for aggregation-heavy queries, lack of database-level tenant isolation, and requirement to maintain a separate Python service regardless. |
| **Database** | PostgreSQL via Supabase | **Finalized** | Single database for all data. JSONB columns for schema-flexible invoice data. Relational tables with foreign keys for multi-tenant hierarchy. MongoDB dropped — no second database needed. PostgreSQL JSONB provides equivalent document flexibility with relational integrity. See §3.2.1 for full schema. |
| **Frontend framework** | Next.js (App Router) + TypeScript | **Finalized** | Industry standard, SSR, file-based routing, native Vercel deployment |
| **CSS/Components** | Tailwind CSS + shadcn/ui | **Finalized** | Consistent design system, accessible components, fast iteration |
| **Authentication** | Clerk + Supabase | **Finalized** | Clerk handles user-facing auth and identity lifecycle. Supabase remains the database, storage, and RLS layer. Some environments still use pre-provisioned app users while open-sign-up provisioning is implemented. See §3.4. |
| **Frontend hosting** | Vercel | **Finalized** | Optimal for Next.js. Preview deploys, global CDN, zero config |
| **Backend framework** | FastAPI (Python) | **Finalized** | AI pipeline (OCR, Gemini, PyMuPDF, Pandas) is Python. FastAPI handles processing pipeline + complex business logic. Simple CRUD goes through Supabase PostgREST directly. |
| **API versioning** | `/api/v1` canonical + `/api` legacy alias (one release) | **Finalized** | Versioned contracts for stability, with low-risk migration window. |
| **Test determinism** | LLM/OCR mocked in tests | **Finalized** | No live external API dependency; stable CI runs. |
| **Schema baseline** | Full-fidelity SQL baseline committed under `db/migrations/0001_mvp_baseline.up.sql` | **Finalized** | Canonical snapshot from Supabase prevents drift. |
| **Backend hosting** | GCP Cloud Run | **Finalized** | Uses existing GCP credits. Auto-scales 0→N. Request timeout up to 60 min. IAM-based security for internal endpoints. See §3.9. |
| **File storage** | Supabase Storage | **Finalized** | S3-compatible, signed URLs, integrated with Supabase access flows. PDFs upload from frontend → Storage, then workers pull them for processing. |
| **Real-time updates** | Supabase Real-time (Postgres WAL) | **Finalized** | Processing progress, new invoices, and invoice detail changes use real-time subscriptions. Dashboard stats use 30s polling (aggregates don't need real-time). Added `processing_stage` column for granular progress. See §3.7. |
| **Multi-tenancy** | Row Level Security (RLS) | **Finalized** | `org_id` isolation enforced at database level. Defense-in-depth: even buggy application code cannot leak data across tenants. |
| **OCR** | Google Cloud Vision API | **Finalized** | Strong layout awareness, handles scanned PDFs well |
| **LLM** | Google Gemini 1.5 Flash | **Finalized** | Cost-effective, fast, good at structured extraction |
| **Email ingestion** | IMAP polling via Cloud Scheduler | **Finalized** | Replace APScheduler with GCP Cloud Scheduler (survives Cloud Run scale-to-zero). Upgrade to Gmail/Outlook API webhooks in v2. |
| **Processing trigger (MVP)** | FastAPI BackgroundTasks | **Finalized** | Simple, no new dependencies. Upload returns immediately; processing runs after response. Acceptable for MVP volumes. See §3.6.1. |
| **Processing trigger (Production)** | GCP Cloud Tasks | **Planned** | Upgrade path from BackgroundTasks. Each invoice = independent request with dedicated timeout. Built-in retry with exponential backoff. Processing function unchanged; only trigger mechanism changes. See §3.6.1. |
| **Scheduling** | GCP Cloud Scheduler | **Finalized** | Replaces in-memory APScheduler. Sends HTTP request to `/internal/poll-email` every 5 min. Works with Cloud Run's request-driven model. |
| **Data export** | Excel download + Cloud sheet push | **Finalized** | Dual output: immediate download and cloud sync to existing workbooks. Cloud sheet connection uses separate OAuth flows (not related to sign-in auth). See §3.5. |
| **Approval workflow** | Review-then-push | **Finalized** | All invoices go through human review before export. AI assists, human confirms |
| **Bulk handling** | Parallel processing with per-file progress | **Finalized** | Process in parallel, show individual status per file |
| **Error strategy** | Retry with enhanced prompts, then manual review | **Finalized** | Two attempts before flagging for human intervention |

---

## 10. Open Questions & Future Scope

### Open Questions

#### Technical & Architecture
1. **Figma file URL** — needed to pull exact design specs, colors, spacing, component structure.
2. **Confidence score calculation** — How does Gemini report confidence? Custom scoring based on field completeness? Threshold for yellow vs red highlighting?

#### Business & Operations
3. **"Time saved" metric** — How is this calculated for the admin dashboard? (e.g., invoices processed × avg manual time per invoice?)
4. **Data retention policy** — How long do we keep invoice data? Are there compliance requirements from restaurant customers? Should invoices auto-delete after a period, or retain indefinitely? Need to understand customer expectations.
5. **Design-partner intake data** — Need concrete invoice volumes and dominant vendor formats for Fox Restaurant Group and Twin Peaks to size throughput and tuning work.

#### User Experience & Permissions
6. **Open-sign-up rollout sequence** — Which environment ships webhook-driven provisioning first, and when does the product stop relying on pre-provisioned users for that environment?

#### Edge Cases
7. **Cancellation implementation** — Requirement is "user can delete/cancel while processing" with lowest-cost implementation. Open: hard cancel (kill task) vs soft cancel (mark cancelled and ignore completion callback).
8. **Vendor onboarding** — When a new vendor starts sending invoices, how is the system configured? Just "it works" via AI, or admin adds vendor rules first? What's the expected accuracy without vendor-specific rules?

#### Schema Implications (from interview)
9. **Custom category taxonomy** — Orgs can customize their category list. Need to design: `org_categories` table? How does default OAISIS taxonomy seed new orgs? How does Gemini classification map to org-specific categories?
10. **Future vendor roll-up analytics** — MVP stores exact extracted vendor names + human corrections. Open for v2: whether to add canonical vendor entities for cross-variant spend rollups.

### Resolved Decisions

| Question | Resolution | Date |
|----------|-----------|------|
| PostgreSQL vs MongoDB | PostgreSQL only via Supabase. MongoDB dropped entirely. JSONB provides document flexibility without a second database. | 2026-02-01 |
| Supabase vs Convex | Supabase. Relational data model, SQL aggregation, RLS multi-tenancy, and Python pipeline compatibility outweigh Convex's real-time DX advantage. | 2026-02-01 |
| Cloud sheet OAuth vs sign-in OAuth | Separate flows. Sign-in auth (identity) and cloud sheet access (data permissions) use different OAuth scopes, tokens, and storage. Auth provider choice does not affect cloud sheet integration. | 2026-02-01 |
| Processing architecture | Two-phase: BackgroundTasks for MVP (simple, no dependencies), Cloud Tasks for production (independent requests, built-in retry, auto-scaling). Processing function is identical in both; only trigger changes. APScheduler replaced by Cloud Scheduler for email polling. | 2026-02-03 |
| Real-time status updates | Supabase Real-time for processing progress, new invoice notifications, and invoice detail updates. Dashboard stats use 30-second polling (aggregates don't need sub-second updates). Added `processing_stage` column for granular progress within `processing` status. | 2026-02-03 |
| Deployment topology | Vercel (frontend) + GCP Cloud Run (backend) + Supabase (DB/Auth/Storage/Real-time) + Cloud Scheduler (email polling) + Cloud Tasks (production job queue). Internal endpoints secured via IAM-based OIDC token verification (not shared secrets). Serverless throughout — costs scale with usage. | 2026-02-03 |
| MVP pricing model | Flat monthly pricing at **$100 per location**. Usage-based tiers above a threshold are a future pricing model decision informed by production analytics. | 2026-02-05 |
| First design partners | Initial target groups are Fox Restaurant Group (~100 locations) and Twin Peaks (~120 locations). Exact volume and vendor mix are pending discovery. | 2026-02-05 |
| Failure accountability | Human-in-the-loop is the safety net. System assists, humans confirm, and contractual confidence-threshold constraints are out of scope for MVP. | 2026-02-05 |
| Duplicate invoice handling | System should detect duplicates (by invoice number + vendor + date, or email message ID) and flag with a warning. Not a hard block — user can proceed if they confirm it's intentional. | 2026-02-03 |
| Partial extraction validation | MVP behavior: mark as review recommended when extracted line-item totals do not match invoice totals. Future enhancement: explicit mismatch warning with both values shown. | 2026-02-05 |
| Mid-processing cancellation | Users can cancel/delete invoices during processing. MVP should implement the lowest-cost safe pattern (hard cancel if feasible; otherwise soft-cancel with terminal `cancelled` status). | 2026-02-05 |
| Role boundaries | MVP exposes two product roles: `Owner` and `Manager`. `Owner` has full org control. `Manager` is an org-wide operator for invoices and vendor rules, but cannot manage members, org settings, or inbox actions. Internal implementation may continue using `admin`/`manager` during the transition. | 2026-03-13 |
| Audit trail visibility | Correction history visible to admins and anyone viewing the invoice. Invoice detail page should show a "History" section with changes. | 2026-02-03 |
| Export destination ownership | Export routing is admin-configured and should support both per-location sheets and corporate rollups, based on customer workflow. | 2026-02-05 |
| Export configuration UX and fallback | Finalized: settings support `org_wide` and `per_location` routing; destination resolution is location override first, then org default fallback. If neither resolves, export is blocked with a clear validation error. | 2026-02-16 |
| Invoice correction after export | Editing is allowed after export. Re-export should overwrite/update the previously exported invoice row (no duplicate append). | 2026-02-05 |
| Vendor name normalization | MVP stores the exact extracted vendor name and allows human correction. Canonical vendor normalization is deferred. | 2026-02-05 |
| Item-level normalization | Not needed for MVP. Category-level aggregation is sufficient. Item matching across invoices deferred to v2+. | 2026-02-03 |
| PDF access | Only the org that uploaded it can access PDFs. OAISIS staff can access for debugging/support purposes. | 2026-02-03 |
| Session revocation | Disabling user account is sufficient. No need for immediate session invalidation — short-lived JWTs will expire naturally. | 2026-02-03 |
| Email integration architecture | Each customer connects their own Gmail/Outlook account via OAuth (not a shared OAISIS inbox). MVP enforces one active inbox per workspace, attached to the workspace's default location. Inbox management actions are Owner-only. Requires Gmail API + Microsoft Graph API integration. | 2026-03-13 |
| Processing failure notifications | Email notification to uploader + in-app toast. Important for email-ingested invoices where no user is actively watching. | 2026-02-03 |
| Bulk operations | Users can bulk select invoices for: delete, approve, export. Affects UI (multi-select in table) and API (batch endpoints). | 2026-02-03 |
| Onboarding flow | First login branches between `Individual` and `Organization`, but both paths still provision the same underlying model: workspace + default location + owner membership. Invite acceptance must happen before self-serve workspace creation. Post-onboarding guidance can then prompt email setup, vendor rules, and export configuration. | 2026-03-13 |
| Personal workspace model | `Individual` is a product presentation choice, not a separate backend model. Personal workspaces still use `organizations + locations` so permissions, invoices, and future multi-location expansion stay consistent. | 2026-03-13 |
| Category taxonomy | OAISIS provides default ~75 categories. Each org can customize their own category list. Classification maps to org-specific categories. | 2026-02-03 |
| Geographic scope | US-only, USD, standard sales tax for MVP. No multi-currency complexity. | 2026-02-03 |
| Rate limits | Max 20 invoices per upload batch. ~100-500 pages per org per day. Rate limiting enforced per org. | 2026-02-03 |
| Service outage handling | If Vision/Gemini is unavailable, queue invoices with "pending - service unavailable" status and auto-retry when service recovers. | 2026-02-03 |
| Authentication provider (runtime) | Clerk + Supabase. Clerk handles sign-in UX and identity lifecycle; Supabase remains the data, storage, and RLS layer. | 2026-03-11 |
| Authentication runtime baseline (deployment) | Some environments still use Clerk + pre-provisioned `public.users` records. Open-signup provisioning is a target-state flow, not a guaranteed current runtime behavior. | 2026-03-11 |
| API versioning | Canonical `/api/v1` paths with temporary `/api` legacy alias (one release). | 2026-02-07 |
| Test determinism | Stub Gemini/LLM calls and mock OCR in tests; no live external API dependency. | 2026-02-07 |
| Supabase schema baseline | Commit full-fidelity baseline SQL under `db/migrations/0001_mvp_baseline.up.sql` sourced from Supabase MCP. | 2026-02-07 |
| Client demo deadline | Solidly functioning tool must be ready by **Feb 14** for client presentation. Team has one week after demo for remaining implementation. | 2026-02-07 |
| Batch size limit | Maximum 20 invoices per user per upload. Twenty invoices is the ideal optimization threshold for parallel processing. | 2026-02-07 |
| Export scope boundary | OAISIS translates invoice data into client Excel fields only. We do NOT build or manage pivot tables, P&L reports, or complex spreadsheet protocols. The client owns their spreadsheet structure. | 2026-02-07 |
| Corporate spreadsheet structure | Export target uses tabs: one tab per restaurant location, final consolidation tab for company-wide P&L overview. Data accumulates over time (typically weekly). | 2026-02-07 |
| Dashboard spreadsheet editing | Embedded spreadsheet view in dashboard for inline data manipulation is a **V2 feature**. MVP uses the existing side-by-side review view with field-level editing. | 2026-02-07 |
| Email polling duplicates | Email polling process needs handling for duplicates and non-invoice emails. Filtering by subject keywords and approved vendor emails; duplicate detection by invoice number + vendor + date. | 2026-02-07 |
| Location inbox operating model (MVP) | One inbox per location and one Cloud Run intake job per location. Manual uploads remain enabled, with pre-queue file-hash dedupe on `org_id + location_id` to reduce OCR/LLM duplicate costs. | 2026-02-17 |
| Audit trail drill-down status | Finalized implementation: `GET /api/invoices/{id}/history` and invoice detail timeline UI now expose chronological invoice-level audit history. | 2026-02-17 |
| Item distribution in export | A single invoice containing multiple items (e.g., chicken, shrimp, tequila) has its data distributed to relevant category fields/sections in the spreadsheet (e.g., poultry, seafood, liquor). | 2026-02-07 |
| Prior pipeline assessment | Previous demo system (shown to Twin Peaks) was not robust enough for scalable enterprise. Current rebuild addresses this. Existing pipeline code to be evaluated and adapted, not used as-is. | 2026-02-07 |

### Future Scope (v2+)

- **Embedded spreadsheet view in dashboard** — users can view and manipulate data representation within the dashboard, enabling scalable classification without hands-on implementation mapping. If dashboard spreadsheet editing is too complex for MVP, this is a V2 feature (confirmed Feb 7, 2026)
- **Email Inbox page** with dedicated email management UI
- **R365/InfoSync direct integration** via OAuth
- **Gmail/Outlook API webhooks** replacing folder polling
- **Full multi-tenant admin** with location-level access control
- **Extended file types**: JPEG, JPG, XLSX, CSV, DOCX
- **Custom field correlation builder** (clients define their own mappings)
- **Analytics dashboard** with spending trends, category breakdowns
- **Mobile-responsive** or native mobile app
- **Item-level normalization** — match similar items across invoices for spend analysis
- **Confidence-based auto-approval** — skip human review for high-confidence extractions
- **Re-export with corrections** — option to push corrected data to sheet after post-export edits
- **Multi-currency support** — CAD, international tax variations
- **Webhook notifications** for downstream systems
- **Per-seat billing infrastructure** — usage metering, limits, billing integration
