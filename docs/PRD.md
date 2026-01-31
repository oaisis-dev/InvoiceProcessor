# Invoice Intelligence — Product Requirements Document

**Product**: Invoice Intelligence (I.I.)
**Company**: OAISIS (openoaisis.com)
**Version**: 1.0 (MVP)
**Last Updated**: 2026-01-31
**Authors**: Yaw Boateng, with input from Brent Reader, Christopher Cahill, Subbu Reddy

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

**OAISIS Differentiator**: AI-native invoice processing that works out of the box — no steep learning curve, no manual data entry. The system identifies items at the line-item level independent of vendor, then organizes them into the correct accounting categories automatically.

### 1.4 Target Users

| Role | Description |
|------|-------------|
| **Restaurant Operator** | Manages 1+ locations. Uploads invoices, reviews processed results, pushes to accounting system |
| **Back-Office Staff** | Day-to-day invoice handling. Drag-and-drop upload, inline corrections, verification |
| **Admin / Multi-Location Manager** | Manages multiple locations. Views stats, manages locations, configures vendor rules |

### 1.5 Team

| Member | Role | Domain |
|--------|------|--------|
| Yaw Boateng | Engineering Lead | yaw@openoaisis.com |
| Brent Reader | Product/Operations | brent@openoaisis.com |
| Christopher Cahill | Strategy/Product | chris@openoaisis.com |
| Subbu Reddy | Engineering | subbu@openoaisis.com |
| Sachin | Engineering | sachin@openoaisis.com |
| Abhishek | Backend Dev (InvoiceProcessor) | GitHub: CGA21 |
| Sai Sruthi | Backend Dev (InvoiceProcessor) | esaisruthi5@gmail.com |
| Nathnael | Backend Dev / Testing | GitHub: Nathnael7 |

---

## 2. Current State Assessment

### 2.1 What Exists Today

The `InvoiceProcessor` codebase implements ~80% of the **backend processing pipeline** as a Python/FastAPI application:

```
[Email Inbox] --> [Mail Handler] --> [PDF Files] --> [Processor Pipeline]
                                                          |
                   +--------------------------------------+------------------+
                   |                                      |                  |
             [Auto-Rotate]                         [OCR: Vision]     [LLM: Gemini]
                   |                                      |                  |
             [Validate]                            [Extract Text]   [Extract Metadata]
                   |                                                         |
             [Account Map] <-------------------------------------------------+
                   |
     +-------------+------------------+
     |             |                  |
  [PostgreSQL] [Excel Write]     [API Send]
  metadata      3 sheets        (disabled)
  lineitems
```

**Tech Stack (current)**:
- **Runtime**: FastAPI + Uvicorn + APScheduler (5-minute email polling)
- **AI/OCR**: Google Cloud Vision API + Google Gemini 1.5 Flash
- **Database**: PostgreSQL — `invoice_metadata` and `invoice_lineitems`
- **Processing**: PyMuPDF, Pandas, openpyxl, Pillow
- **Mail**: Python stdlib IMAP/SMTP
- **External API**: DL API client (commented out, incomplete)

**Key Files**:

| File | Purpose |
|------|---------|
| `app.py` | FastAPI entry point, starts scheduler |
| `scheduler/jobs.py` | Pipeline orchestration (mail -> process -> reply) |
| `services/processor.py` | Single-invoice processing pipeline |
| `AI_Processing/gemini.py` | Gemini LLM: metadata extraction + 75-category classification |
| `AI_Processing/gv.py` | Google Vision OCR with layout preservation |
| `File_Handling/file_handling.py` | Excel output (LineItems, Metadata, CategorySummary sheets) |
| `File_Handling/autorotate.py` | PDF rotation detection/correction |
| `Vendor_Processing/preprocessor.py` | Validation + account/subaccount mapping via CSV |
| `Vendor_Processing/sysco.py` | Sysco-specific invoice parsing |
| `db/connection.py` | PostgreSQL connection |
| `db/store_metadata.py` | Invoice metadata storage |
| `db/store_lineitems.py` | Line items storage |
| `Mail_Processing/mail.py` | IMAP inbox polling + SMTP reply |
| `api/dl_api_client.py` | DL API client (disabled) |

### 2.2 What Does NOT Exist Yet

- No frontend / web application (backend-only email polling)
- No user authentication or SSO
- No web-based upload UI
- No dashboard or visual status display
- No admin panel or location management
- No R365/InfoSync integration (API client is commented out)
- No inline correction capability (results are write-once)
- No audit trail
- No multi-tenant architecture (no concept of "organizations" or "locations")

### 2.3 Known Bugs (10 Critical)

All documented in `FOR_YAW.md`. These must be fixed before the pipeline runs:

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

```
+--------------------------------------------------------------+
|                  FRONTEND (Next.js App Router)                |
|  +----------+----------+----------+----------+-----------+   |
|  |Dashboard | All      | Upload   | Settings | Processing|   |
|  |          | Invoices |          |          | History   |   |
|  +----------+----------+----------+----------+-----------+   |
+-----------------------------+--------------------------------+
                              | REST API / WebSocket
+-----------------------------+--------------------------------+
|                  BACKEND (FastAPI on GCP Cloud Run)           |
|  +----------+----------+----------+----------+-----------+   |
|  |Auth      |Invoice   |Processing| Excel    | Admin     |   |
|  |(Clerk/   |Upload API|Pipeline  | Export   | Service   |   |
|  | WorkOS)  |          |          | Service  |           |   |
|  +----------+----------+----------+----------+-----------+   |
+-----------------------------+--------------------------------+
                              |
+-----------------------------+--------------------------------+
|                  DATA LAYER                                   |
|  +----------------------------------------------------------+ |
|  | PostgreSQL                                                | |
|  | - Users/Auth          - invoice_metadata (JSONB)          | |
|  | - Organizations       - invoice_lineitems (JSONB)         | |
|  | - Locations           - raw_text / OCR results            | |
|  | - Audit logs          - PDF file references               | |
|  | - Vendor rules                                            | |
|  | - Settings                                                | |
|  +----------------------------------------------------------+ |
+--------------------------------------------------------------+
                              |
+-----------------------------+--------------------------------+
|                  EXTERNAL SERVICES                            |
|  +----------+----------+----------+----------+-----------+   |
|  | Google   | Google   | Clerk/   | OneDrive/| R365/     |   |
|  | Vision   | Gemini   | WorkOS   | GSheets  | InfoSync  |   |
|  | (OCR)    | (LLM)    | (Auth)   | (Export) | (Future)  |   |
|  +----------+----------+----------+----------+-----------+   |
+--------------------------------------------------------------+
```

### 3.2 Database Strategy

**PostgreSQL** (single database):
- Users and authentication (synced with Clerk/WorkOS)
- Organizations and locations (multi-tenant)
- Invoice metadata (JSONB — flexible vendor/customer/invoice info)
- Invoice line items (JSONB — schema may vary by vendor)
- Raw OCR text and processing artifacts
- PDF file references
- Audit logs (who did what, when, to which invoice)
- Vendor rules and field mappings
- Application settings and preferences
- Processing job records (status tracking)

### 3.3 Invoice Status Flow (7 States)

```
[Uploaded] --> [Queued] --> [Processing] --> [Ready for Review] --> [Approved] --> [Pushed to Excel]
                                |
                                +--> [Failed / Needs Manual Review]
```

| Status | Description |
|--------|-------------|
| **Uploaded** | File received (via web upload or email) |
| **Queued** | In processing queue, waiting for pipeline slot |
| **Processing** | OCR + AI extraction + classification in progress |
| **Ready for Review** | Processing complete; awaiting user review/approval |
| **Failed / Needs Manual Review** | AI extraction failed or confidence too low; requires manual intervention |
| **Approved** | User has reviewed and confirmed the extracted data |
| **Pushed to Excel** | Data has been exported to the client's cloud spreadsheet |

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
| 10 | **Notifications and Security** | Auth flows (login/logout via Clerk/WorkOS) |

### 4.2 Deferred to v2+

| # | Page | Reason |
|---|------|--------|
| 3 | **Settings** (parent) | General Settings page covers MVP needs |
| 4 | **Email Inbox** | Email polling works in background; dedicated UI comes later |
| 7 | **Connected Sales Sheet Authentication** | R365/InfoSync OAuth integration is complex; cloud Excel export covers MVP |

### 4.3 MVP User Journey

1. **Sign in** via Clerk/WorkOS (Google or Microsoft SSO)
2. **Land on Dashboard** — see stats (invoices processed today, pending review, total time saved)
3. **Upload invoices** — drag-and-drop PDFs into the upload modal (1 or batch of 20+)
4. **Watch progress** — batch progress bar per file (Uploaded -> Queued -> Processing)
5. **Review results** — side-by-side view: original PDF on left, editable data table on right. Low-confidence fields highlighted in yellow/red
6. **Make corrections** — edit any field inline. Fix vendor name, category, amounts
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
2. **Cloud Excel (OneDrive/Google Sheets)**: Push to the client's existing shared workbook. Appends rows to their established sheet structure

---

## 5. Epics & User Stories

### EPIC 1: User Authentication [HIGH PRIORITY]

> SSO login for secure, easy access and auditing

| ID | Type | Story | Priority |
|----|------|-------|----------|
| AUTH-1 | Epic | Implement user authentication flow (sign in/sign out) | High |
| AUTH-2 | Epic | SSO login for secure, easy access and auditing | High |
| AUTH-3 | Story | As a user, I want to easily sign in and out of the I.I. app | High |

**Implementation approach**: Clerk or WorkOS for authentication. Supports Google OAuth + Microsoft OAuth out of the box. Handles SSO, user management, and session handling.

**Tasks**:
- [ ] Integrate Clerk/WorkOS SDK with Next.js frontend
- [ ] Set up Clerk/WorkOS project with Google + Microsoft OAuth providers
- [ ] Build sign-in page (Figma page 10 reference)
- [ ] Build sign-out flow
- [ ] Sync Clerk/WorkOS user data to PostgreSQL (webhook or middleware)
- [ ] Implement protected routes (middleware) in Next.js
- [ ] Set up role-based access (User vs Admin)
- [ ] Build FastAPI auth middleware (verify Clerk/WorkOS JWT tokens)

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
  - [ ] Filter by status (all 7 states), date range, vendor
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
  - [ ] Status progression through 7 states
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
2. User drops 1-N PDF files (or clicks to browse)
3. Files are validated client-side (type: .pdf, size: < 50MB each)
4. Files uploaded to FastAPI backend via multipart form
5. Backend saves files, creates invoice records with status "Uploaded"
6. Backend enqueues each file for processing (status -> "Queued")
7. Frontend shows per-file progress cards:
   - File name, upload timestamp
   - Status badge (progresses through states)
   - Progress bar during "Processing" state
8. As each file completes, status updates to "Ready for Review" or "Failed"
9. User clicks any completed file to open the Review view

### 6.2 Invoice Review & Approval Flow

**Trigger**: User clicks an invoice in "Ready for Review" status

**Layout**: Side-by-side view
- **Left panel**: PDF viewer (embedded PDF renderer, paginated)
- **Right panel**: Editable data table

**Data table structure**:
- **Metadata section**: Invoice #, date, due date, vendor name, vendor address, customer info, subtotal, tax, total
- **Line items table**: qty, pack, size, unit, description, code, unit_price, extended_price, category, account, subAccount
- Low-confidence fields highlighted in yellow (< 80% confidence) or red (< 50%)
- All fields are editable inline (click to edit)

**Actions**:
- "Approve" — sets status to "Approved", records audit event
- "Download Excel" — generates .xlsx and triggers browser download
- "Push to Sheet" — sends data to connected cloud spreadsheet, sets status to "Pushed"
- "Reject" — sends back to "Failed/Needs Manual Review" with optional note

### 6.3 Error Handling & Retry Flow

**When AI extraction fails**:
1. First attempt: Standard Gemini extraction with current prompts
2. Retry: Enhanced prompts (more context, different temperature settings)
3. If retry fails: Mark invoice as "Failed / Needs Manual Review"
4. User sees the original PDF and an empty/partially-filled form
5. User can manually enter data or re-upload a cleaner scan
6. System notifies user of failure (in-app notification + optional email)

### 6.4 Batch Processing

**When user uploads 20 files at once**:
1. All files enter "Uploaded" state simultaneously
2. Backend processes files in parallel (ThreadPoolExecutor, configurable concurrency)
3. Frontend shows a batch progress view:
   - Total files: 20
   - Completed: X / 20
   - Per-file status cards with individual progress
4. As each file completes, its status updates independently
5. User can review completed invoices while others are still processing

### 6.5 Cloud Excel Export

**Target**: Client's existing shared OneDrive workbook or Google Sheet

**Standardized columns** (all vendors write to the same sheet):
- vendor_name, invoice_id, invoice_date, quantity, item_name, category, subcategory, unit_price, extended_price

**Connection setup** (in General Settings):
1. User provides the URL/ID of their cloud spreadsheet
2. System authenticates via Microsoft Graph API (OneDrive) or Google Sheets API
3. System detects existing columns and maps them
4. On "Push to Sheet", data is appended as new rows

### 6.6 Vendor Rules Engine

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

All bugs documented in `FOR_YAW.md` have been fixed. The pipeline is now runnable.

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
- [ ] Verify all 10 test files in `tests/` pass
- [ ] Run end-to-end pipeline test with a sample invoice PDF

### 7.3 New Backend API Layer — COMPLETED 2026-01-31

REST endpoints created in `api/routes/` with FastAPI routers, wired into `app.py` with CORS middleware:

- [x] Create `api/routes/` directory with FastAPI routers
- [x] `POST /api/invoices/upload` — accept multipart file upload
- [x] `GET /api/invoices` — list invoices (paginated, filterable)
- [x] `GET /api/invoices/{id}` — get invoice detail
- [x] `PUT /api/invoices/{id}` — update extracted data
- [x] `POST /api/invoices/{id}/approve` — approve invoice
- [x] `POST /api/invoices/{id}/export` — export to Excel
- [x] `GET /api/invoices/{id}/status` — get processing status
- [x] `GET /api/dashboard/stats` — dashboard metrics
- [x] `GET /api/processing-history` — processing run history
- [x] `GET /api/health` — health check endpoint
- [ ] CRUD endpoints for vendor rules and settings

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

### Sprint 1: Foundation & Auth
**Goal**: Fix bugs, set up frontend, establish authentication

- [x] Fix all 10 backend bugs (Phase 0) — **Done 2026-01-31**
- [x] Create REST API layer in FastAPI (invoice upload + list + dashboard endpoints) — **Done 2026-01-31**
- [x] Set up Next.js App Router project with TypeScript + Tailwind + shadcn/ui — **Done 2026-01-31**
- [x] Set up CI pipeline (GitHub Actions) — **Done 2026-01-31**
- [ ] Fix test infrastructure (import paths, verify all tests pass)
- [ ] Set up PostgreSQL database + initial schema (users, orgs, settings, invoices, line items)
- [ ] Integrate Clerk/WorkOS authentication
- [ ] Build sign-in / sign-out flows
- [ ] Set up Vercel deployment (frontend)
- [ ] Set up GCP Cloud Run deployment (backend)

### Sprint 2: Core Upload & Dashboard
**Goal**: Users can upload invoices and see the dashboard

- Build Dashboard page (Figma page 1)
- Build Upload Invoices modal (Figma page 5) with drag-and-drop
- Connect frontend upload to backend `POST /api/invoices/upload`
- Implement batch processing with per-file status tracking
- Build real-time status updates (polling initially)
- Build All Invoices table page (Figma page 2) with filters and search
- Implement processing status progression through 7 states

### Sprint 3: Review, Correction & Export
**Goal**: Users can review, correct, and export AI-extracted data

- Build side-by-side Invoice Review view (PDF viewer + editable table)
- Implement confidence score highlighting (yellow/red for low confidence)
- Build inline data editing with save
- Build "Approve" workflow
- Build Excel download export
- Begin cloud Excel integration (OneDrive/Google Sheets connection)
- Implement retry logic for failed AI extractions
- Build "Failed / Needs Manual Review" flow

### Sprint 4: Settings, Vendor Rules & History
**Goal**: Users can configure vendor rules and view processing history

- Build General Settings page (Figma page 8)
- Build Vendor Rules page (Figma page 9) with field mappings + category overrides
- Integrate vendor rules into the processing pipeline
- Build Processing History page (Figma page 6)
- Implement audit log recording
- Build notification system (in-app + email for processing completion/failure)

### Sprint 5: Admin, Polish & Launch
**Goal**: Admin features, multi-tenant foundation, production readiness

- Build multi-tenant data model (orgs -> locations -> users)
- Build basic admin dashboard (stats, location list)
- Complete cloud Excel push functionality
- Performance optimization (parallel processing, caching)
- Security hardening (input validation, rate limiting, CORS, CSP)
- End-to-end testing across all user flows
- Error monitoring setup (Sentry or similar)
- Documentation (API docs, user guide)

### Future Sprints (v2+)
- Email Inbox page (Figma page 4) — dedicated email management UI
- Connected Sales Sheet Authentication (Figma page 7) — R365/InfoSync OAuth
- Gmail/Outlook API webhooks (replace IMAP polling)
- Full admin panel with location CRUD
- Extended file type support (JPEG, JPG, XLSX, CSV)
- Mobile-responsive design optimization
- Custom field correlation builder (Chris's long-term vision)

---

## 9. Technical Decisions (Finalized)

| Decision | Choice | Rationale |
|----------|--------|-----------|
| **Frontend framework** | Next.js (App Router) + TypeScript | Industry standard, SSR, file-based routing, native Vercel deployment |
| **CSS/Components** | Tailwind CSS + shadcn/ui | Consistent design system, accessible components, fast iteration |
| **Authentication** | Clerk or WorkOS | Google + Microsoft SSO out of the box. No need to build auth from scratch |
| **Frontend hosting** | Vercel | Optimal for Next.js. Preview deploys, global CDN, zero config |
| **Backend framework** | FastAPI (Python) | Existing codebase. Good for Gemini/AI workloads. Async support |
| **Backend hosting** | GCP Cloud Run | Uses existing GCP credits. Auto-scales. Long request timeout for processing |
| **Database** | PostgreSQL | Single database for all data. JSONB columns for schema-flexible invoice data (metadata, line items, OCR text). Relational tables for users, orgs, locations, audit logs, vendor rules, settings |
| **OCR** | Google Cloud Vision API | Strong layout awareness, handles scanned PDFs well |
| **LLM** | Google Gemini 1.5 Flash | Cost-effective, fast, good at structured extraction |
| **Email ingestion** | IMAP polling (existing) | Keep for MVP. Upgrade to Gmail/Outlook API webhooks in v2 |
| **Data export** | Excel download + Cloud sheet push | Dual output: immediate download and cloud sync to existing workbooks |
| **Approval workflow** | Review-then-push | All invoices go through human review before export. AI assists, human confirms |
| **Bulk handling** | Parallel processing with per-file progress | Process in parallel, show individual status per file |
| **Error strategy** | Retry with enhanced prompts, then manual review | Two attempts before flagging for human intervention |

---

## 10. Open Questions & Future Scope

### Open Questions

1. **Figma file URL** — needed to pull exact design specs, colors, spacing, component structure
2. **Confidence score calculation** — How does Gemini report confidence? Custom scoring based on field completeness? Threshold for yellow vs red highlighting?
3. **"Time saved" metric** — How is this calculated for the admin dashboard? (e.g., invoices processed x avg manual time per invoice?)
4. **Multi-location scope for MVP** — Does v1 need location-level data isolation, or is it single-org for now?
5. **Cloud sheet auth** — Does the client use OneDrive or Google Sheets primarily? Which API integration to prioritize?
6. **Notification channels** — In-app only for MVP? Or also email notifications?
7. **Data retention** — How long do we keep invoice data? Any compliance requirements?
8. **Rate limits** — Google Vision and Gemini API quotas. What's the expected invoice volume per day?
9. **Vendor onboarding** — When a new vendor starts sending invoices, how is the system configured? Just "it works" via AI, or admin adds vendor rules first?

### Future Scope (v2+)

- **Email Inbox page** with dedicated email management UI
- **R365/InfoSync direct integration** via OAuth
- **Gmail/Outlook API webhooks** replacing IMAP polling
- **Full multi-tenant admin** with location-level access control
- **Extended file types**: JPEG, JPG, XLSX, CSV, DOCX
- **Custom field correlation builder** (clients define their own mappings)
- **Analytics dashboard** with spending trends, category breakdowns
- **Mobile-responsive** or native mobile app
- **Bulk approval** (approve multiple invoices at once)
- **Duplicate detection** (flag invoices that may have been processed before)
- **Webhook notifications** for downstream systems
