# API Contracts & Integration

> Comprehensive contract reference for all REST API endpoints, Pub/Sub messaging, webhook handling, and inter-service integration patterns in Invoice Intelligence.
>
> **Audience:** Engineers integrating with or extending the II API.
>
> **Source of truth:** This document is derived from the actual route handler implementations. When in doubt, read the source files referenced in each section.

---

## Table of Contents

- [Overview](#overview)
- [Frontend API Routes](#frontend-api-routes)
  - [Invoice Upload](#1-invoice-upload)
  - [Invoice Update](#2-invoice-update)
  - [Invoice Delete](#3-invoice-delete)
  - [Invoice Approve](#4-invoice-approve)
  - [Invoice Export (Single)](#5-invoice-export-single)
  - [Invoice Export by Category (Batch)](#6-invoice-export-by-category-batch)
  - [Invoice Status Polling](#7-invoice-status-polling)
  - [Invoice History](#8-invoice-history)
  - [Invoice PDF Download](#9-invoice-pdf-download)
  - [Invoice Retry / Reprocess](#10-invoice-retry--reprocess)
  - [Duplicate Check](#11-duplicate-check)
  - [Resolve Duplicate](#12-resolve-duplicate)
  - [Organization Settings](#13-organization-settings)
  - [Vendor Rules](#14-vendor-rules)
- [Backend Worker Endpoints](#backend-worker-endpoints)
- [Pub/Sub Contract](#pubsub-contract)
- [Webhook Contracts](#webhook-contracts)
- [Response Patterns](#response-patterns)
- [Status Vocabulary](#status-vocabulary)
- [Error Handling](#error-handling)
- [Authentication & Authorization](#authentication--authorization)
- [Integration Patterns](#integration-patterns)
- [Rate Limiting & Quotas](#rate-limiting--quotas)

---

## Overview

Invoice Intelligence is a two-service architecture with asynchronous processing:

```
┌─────────────────────────┐          ┌─────────────────────┐
│  Frontend Service       │          │  Processing Worker   │
│  (Next.js on Cloud Run) │─Pub/Sub─▶│  (FastAPI on         │
│                         │          │   Cloud Run)         │
│  /api/* route handlers  │          │                      │
│  Clerk auth             │          │  POST /process       │
│  Supabase (RLS client)  │          │  GET  /health        │
└────────┬────────────────┘          └──────────┬───────────┘
         │                                      │
         │           ┌──────────────┐           │
         └──────────▶│  Supabase    │◀──────────┘
                     │  (PostgreSQL │
                     │   + RLS)     │
                     └──────────────┘
```

**Service boundaries:**

| Service | Role | Auth Model | Base URL |
|---------|------|------------|----------|
| Frontend (Next.js) | User-facing API, file upload, data review, export | Clerk JWT via `requireAuthContext()` | `https://<frontend-domain>/api/` |
| Processing Worker (FastAPI) | Async invoice pipeline execution | Pub/Sub push (service-to-service IAM) | `https://<worker-domain>/` |
| Email Intake (Cloud Run Job) | IMAP polling, PDF extraction, Pub/Sub publish | Service account credentials | N/A (cron-triggered) |

All frontend API routes live under `frontend/src/app/api/` using Next.js App Router conventions. The worker exposes only two endpoints.

---

## Frontend API Routes

All frontend routes enforce authentication via `requireAuthContext()` (Clerk JWT resolution to app user context). Routes that mutate data additionally enforce role checks via `assertRole()` and location scoping via `assertLocationAccess()`.

### 1. Invoice Upload

**`POST /api/invoices/upload`**

Upload one or more PDF/image files for processing.

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/invoices/upload/route.ts` |
| Auth | `requireAuthContext()` |
| Role | Any authenticated user |
| Content-Type | `multipart/form-data` |

**Request body (form data):**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `files` | `File[]` | Yes | One or more files. Max 20 files. Max 10 MB each. |
| `location_id` | `string` | No | Target location. Defaults to user's assigned location. |
| `file_ids` | `string[]` | No | Client-side file identifiers for correlation. One per file, same order. |

**Accepted MIME types:** `application/pdf`, `image/png`, `image/jpeg`, `image/tiff`

**Response (201 Created / 200 OK):**

```json
{
  "uploaded": 2,
  "skipped_duplicates": 0,
  "failed": 1,
  "invoiceIds": ["uuid-1", "uuid-2"],
  "results": [
    {
      "fileName": "invoice-a.pdf",
      "fileId": "client-id-1",
      "invoiceId": "uuid-1",
      "status": "queued"
    },
    {
      "fileName": "invoice-b.pdf",
      "fileId": "client-id-2",
      "invoiceId": "uuid-2",
      "status": "queued"
    },
    {
      "fileName": "duplicate.pdf",
      "fileId": "client-id-3",
      "status": "skipped_duplicate",
      "duplicateOf": "uuid-existing",
      "duplicateUploadedAt": "2026-03-01T10:00:00.000Z"
    }
  ]
}
```

**Response status codes:**

| Code | Condition |
|------|-----------|
| `201` | At least one file was successfully queued |
| `200` | All files were skipped as duplicates (none queued, none failed) |
| `400` | No files provided, too many files, invalid MIME type, file too large, missing location |
| `401` | Unauthenticated |
| `403` | Location access denied |
| `500` | All uploads failed |

**Per-file result statuses:** `queued`, `failed`, `skipped_duplicate`

**Deduplication:** SHA-256 file hash checked against existing invoices in the same org + location within a 72-hour window. Duplicates of cancelled/failed invoices are allowed through.

**Side effects:**
- Uploads PDF to GCS at `invoices/{invoice_id}/{filename}`
- Creates `invoices` row with status `queued`
- Creates `processing_jobs` row with status `pending`
- Publishes Pub/Sub message to trigger processing
- Writes audit log entry (`invoice_uploaded` or `invoice_upload_skipped_duplicate`)

---

### 2. Invoice Update

**`PUT /api/invoices/{id}`**

Edit invoice metadata and/or line items. Also handles cancellation.

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/invoices/[id]/route.ts` |
| Auth | `requireAuthContext()` + location access |
| Role | Any user for edits; `admin` or `manager` for cancellation |
| Content-Type | `application/json` |

**Editable statuses:** `ready_for_review`, `exported`

**Request body:**

```json
{
  "vendor_name": "Sysco Foods",
  "invoice_number": "INV-2026-0042",
  "invoice_date": "2026-03-01",
  "total_amount": 1523.47,
  "line_items": [
    {
      "id": "existing-item-uuid",
      "description": "Chicken Breast 10lb",
      "quantity": 5,
      "unit_price": 42.99,
      "extended_price": 214.95,
      "category": "Poultry",
      "account": 5100,
      "sub_account": 10
    },
    {
      "description": "New item (no id = insert)",
      "quantity": 1,
      "unit_price": 10.00,
      "extended_price": 10.00
    }
  ],
  "metadata": {
    "non_invoice_override": true
  }
}
```

**Allowed invoice fields:** `vendor_name`, `invoice_number`, `invoice_date`, `total_amount`

**Cancellation (admin/manager only):**

```json
{
  "status": "cancelled",
  "rejection_note": "Duplicate of prior month invoice"
}
```

**Line item fields:** `id`, `sort_order`, `quantity`, `size`, `unit`, `description`, `item_code`, `unit_price`, `extended_price`, `tax_amount`, `category`, `account`, `sub_account`, `extra`

**Line item behavior:**
- Items with a matching `id` are updated
- Items without an `id` are inserted
- Existing items whose `id` is absent from the incoming array are deleted

**Response (200 OK):** The full updated invoice record with `line_items` array.

**Error responses:**

| Code | Condition |
|------|-----------|
| `400` | Invalid JSON, no valid fields, invalid status transition, invoice not in editable status |
| `404` | Invoice not found |
| `403` | Location access violation or insufficient role |
| `500` | Database update failure |

---

### 3. Invoice Delete

**`DELETE /api/invoices/{id}`**

Permanently delete an invoice and its PDF from storage.

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/invoices/[id]/route.ts` |
| Auth | `requireAuthContext()` + `assertRole(["admin", "manager"])` + location access |
| Role | `admin` or `manager` |

**Response (200 OK):**

```json
{ "success": true }
```

**Side effects:**
- Deletes PDF from GCS
- Deletes invoice row via admin client (bypasses RLS; CASCADE deletes child records)
- Writes audit log entry before deletion

**Error responses:**

| Code | Condition |
|------|-----------|
| `404` | Invoice not found |
| `403` | Insufficient role or location access violation |
| `500` | Database deletion failure |

---

### 4. Invoice Approve

**`POST /api/invoices/{id}/approve`**

Transition an invoice from `ready_for_review` to `approved`.

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/invoices/[id]/approve/route.ts` |
| Auth | `requireAuthContext()` + `assertRole(["admin", "manager"])` + location access |
| Role | `admin` or `manager` |
| Request body | None |

**Precondition:** Invoice must be in `ready_for_review` status.

**Response (200 OK):** The full updated invoice record with `status: "approved"`, `approved_by`, and `approved_at` fields set.

**Error responses:**

| Code | Condition |
|------|-----------|
| `400` | Invoice is already approved, or not in `ready_for_review` status |
| `404` | Invoice not found |
| `403` | Insufficient role or location access violation |
| `500` | Database update failure |

---

### 5. Invoice Export (Single)

**`POST /api/invoices/{id}/export`**

Generate and download an XLSX export of a single invoice.

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/invoices/[id]/export/route.ts` |
| Auth | `requireAuthContext()` + `assertRole(["admin", "manager"])` + location access |
| Role | `admin` or `manager` |
| Request body | None |

**Precondition:** Invoice must be in `approved` or `exported` status.

**Response:** Binary XLSX file download.

```
Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
Content-Disposition: attachment; filename="invoice-INV_2026_0042.xlsx"
```

**Status transition:**
- `approved` -> `exported` (first export)
- `exported` -> `exported` (re-export, idempotent)

**Export routing:** The destination format is resolved from organization settings (`export_routing` configuration). The export metadata (destination, source, timestamp) is recorded in the invoice's `metadata.export` field.

**Error responses:**

| Code | Condition |
|------|-----------|
| `400` | Invoice not in `approved` or `exported` status |
| `404` | Invoice not found |
| `403` | Insufficient role or location access violation |
| `500` | Failed to load org settings, fetch line items, or update status |

---

### 6. Invoice Export by Category (Batch)

**`POST /api/invoices/export-by-category`**

Generate an XLSX export of line items across multiple invoices, grouped by category.

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/invoices/export-by-category/route.ts` |
| Auth | `requireAuthContext()` + `assertRole(["admin", "manager"])` |
| Role | `admin` or `manager` |
| Content-Type | `application/json` |

**Request body (all fields optional):**

```json
{
  "status": "approved",
  "search": "Sysco",
  "source": "email",
  "duplicateStatus": "none",
  "dateFrom": "2026-01-01",
  "dateTo": "2026-03-31"
}
```

| Field | Type | Description |
|-------|------|-------------|
| `status` | `string` | Filter by invoice status |
| `search` | `string` | Search vendor_name, invoice_number, or original_filename (ILIKE) |
| `source` | `string` | Filter by source (`web_upload`, `email`, or `all`) |
| `duplicateStatus` | `string` | Filter by duplicate_status |
| `dateFrom` | `string` | Invoice date >= this value |
| `dateTo` | `string` | Invoice date <= this value |

**Response:** Binary XLSX file download.

```
Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
Content-Disposition: attachment; filename="invoice-items-by-category-2026-03-09.xlsx"
```

**Error responses:**

| Code | Condition |
|------|-----------|
| `404` | No invoices match the filters |
| `403` | Insufficient role |
| `500` | Database query failure |

---

### 7. Invoice Status Polling

**`GET /api/invoices/{id}/status`**

Lightweight endpoint for polling processing progress.

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/invoices/[id]/status/route.ts` |
| Auth | `requireAuthContext()` + location access |
| Role | Any authenticated user |

**Response (200 OK):**

```json
{
  "id": "b88910e2-84e8-4066-8daa-c61f38ed63d4",
  "status": "processing",
  "progress": 65,
  "processing_stage": "ocr",
  "error_message": null,
  "updated_at": "2026-03-09T10:15:00.000Z"
}
```

| Field | Type | Description |
|-------|------|-------------|
| `id` | `string` | Invoice UUID |
| `status` | `string` | Current invoice status (see [Status Vocabulary](#status-vocabulary)) |
| `progress` | `integer` | 0-100 percentage through pipeline |
| `processing_stage` | `string \| null` | Current pipeline step name |
| `error_message` | `string \| null` | Error details if failed |
| `updated_at` | `string` | ISO-8601 timestamp of last update |

**Frontend polling pattern:** Poll every 2 seconds. Stop polling when status reaches a terminal state: `ready_for_review`, `failed`, `approved`, `exported`, `cancelled`.

---

### 8. Invoice History

**`GET /api/invoices/{id}/history`**

Retrieve the audit trail for a single invoice.

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/invoices/[id]/history/route.ts` |
| Auth | `requireAuthContext()` + location access |
| Role | Any authenticated user |

**Response (200 OK):**

```json
{
  "history": [
    {
      "id": "audit-log-uuid",
      "action": "invoice_uploaded",
      "resource_type": "invoice",
      "resource_id": "invoice-uuid",
      "changes": {
        "file_name": "invoice.pdf",
        "location_id": "loc-uuid",
        "source": "web_upload"
      },
      "created_at": "2026-03-09T09:00:00.000Z",
      "actor": {
        "id": "user-uuid",
        "email": "user@example.com",
        "display_name": "Jane Doe"
      }
    }
  ]
}
```

**Audit actions tracked:** `invoice_uploaded`, `invoice_upload_skipped_duplicate`, `invoice_corrected`, `invoice_approved`, `invoice_exported`, `invoice_deleted`

---

### 9. Invoice PDF Download

**`GET /api/invoices/{id}/pdf`**

Download the original uploaded PDF for an invoice.

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/invoices/[id]/pdf/route.ts` |
| Auth | `requireAuthContext()` + location access |
| Role | Any authenticated user |

**Response:** Binary PDF file.

```
Content-Type: application/pdf
Cache-Control: private, max-age=3600
```

**Error responses:**

| Code | Condition |
|------|-----------|
| `404` | Invoice not found or no stored path |
| `403` | Location access violation |
| `500` | GCS download failure |

---

### 10. Invoice Retry / Reprocess

**`POST /api/invoices/{id}/retry`**

Re-run the full processing pipeline for an invoice from scratch.

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/invoices/[id]/retry/route.ts` |
| Auth | `requireAuthContext()` + `assertRole(["admin", "manager"])` + location access |
| Role | `admin` or `manager` |
| Request body | None |

**Response (200 OK):**

```json
{
  "status": "queued",
  "attempt": 3
}
```

**Side effects:**
- Resets invoice to `queued` status with all extracted data cleared (`vendor_name`, `invoice_number`, `invoice_date`, `total_amount`, `raw_text`, `confidence_scores`, `metadata`, `progress`, `processing_stage`, `duplicate_status`)
- Deletes all existing `invoice_line_items` for this invoice
- Creates new `processing_jobs` row with incremented attempt number
- Publishes Pub/Sub message with `source: "retry"`

**Error responses:**

| Code | Condition |
|------|-----------|
| `404` | Invoice not found |
| `403` | Insufficient role or location access violation |
| `500` | Database reset or Pub/Sub publish failure |

---

### 11. Duplicate Check

**`POST /api/invoices/{id}/check-duplicate`**

Run an on-demand duplicate check for an already-processed invoice.

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/invoices/[id]/check-duplicate/route.ts` |
| Auth | `requireAuthContext()` + location access |
| Role | Any authenticated user |
| Request body | None |

**Precondition:** Invoice must have `vendor_name` and `invoice_number` populated.

**Response (200 OK):**

```json
{
  "duplicate_status": "suspected",
  "match_count": 2
}
```

| `duplicate_status` value | Meaning |
|--------------------------|---------|
| `"none"` | No duplicates found |
| `"suspected"` | Matching invoices found; grouped for review |

**Side effects:**
- Acquires/releases Postgres advisory lock for serialization (same lock key algorithm as the worker pipeline)
- Updates `duplicate_status`, `duplicate_of`, and `duplicate_group_id` on this invoice and all matching invoices
- Writes audit log entry

**Error responses:**

| Code | Condition |
|------|-----------|
| `404` | Invoice not found |
| `422` | Missing vendor name or invoice number |
| `403` | Location access violation |

---

### 12. Resolve Duplicate

**`PATCH /api/invoices/{id}/resolve-duplicate`**

Resolve a duplicate warning by dismissing or confirming the duplicate.

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/invoices/[id]/resolve-duplicate/route.ts` |
| Auth | `requireAuthContext()` + `assertRole(["admin", "manager"])` + location access |
| Role | `admin` or `manager` |
| Content-Type | `application/json` |

**Request body:**

```json
{
  "action": "dismiss"
}
```

| `action` value | Effect |
|----------------|--------|
| `"dismiss"` | Sets `duplicate_status` to `"dismissed"`. Invoice remains active. |
| `"confirm_duplicate"` | Sets `duplicate_status` to `"confirmed_duplicate"` and `status` to `"cancelled"`. |

**Response (200 OK):**

```json
{ "success": true }
```

**Error responses:**

| Code | Condition |
|------|-----------|
| `400` | Invalid action value |
| `404` | Invoice not found |
| `403` | Insufficient role or location access violation |
| `500` | Database update failure |

---

### 13. Organization Settings

#### Get Settings

**`GET /api/settings`**

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/settings/route.ts` |
| Auth | `requireAuthContext()` |
| Role | Any authenticated user |

**Response (200 OK):**

```json
{
  "organization": {
    "id": "org-uuid",
    "name": "Restaurant Group Inc.",
    "slug": "restaurant-group",
    "logo_url": null,
    "settings": {
      "export_routing": { ... }
    },
    "created_at": "2026-01-15T00:00:00.000Z",
    "updated_at": "2026-03-09T12:00:00.000Z"
  },
  "locations": [
    { "id": "loc-uuid", "name": "Main Kitchen", "is_active": true }
  ]
}
```

#### Update Settings

**`PUT /api/settings`**

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/settings/route.ts` |
| Auth | `requireAuthContext()` + `assertRole(["admin"])` |
| Role | `admin` only |
| Content-Type | `application/json` |

**Request body:**

```json
{
  "name": "Updated Org Name",
  "settings": {
    "export_routing": {
      "default_destination": "download",
      "location_overrides": {}
    }
  }
}
```

**Allowed fields:** `name` (non-empty string), `settings` (object, shallow-merged with existing settings).

**Response (200 OK):** Same shape as GET response with updated values.

**Validation:** Export routing configuration is validated against the organization's active locations.

**Error responses:**

| Code | Condition |
|------|-----------|
| `400` | Invalid JSON, empty name, invalid settings object, invalid export routing config |
| `403` | Insufficient role (non-admin) |
| `404` | Organization not found |
| `500` | Database update failure |

---

### 14. Vendor Rules

Vendor rules control category overrides and GL account mappings applied during the classification pipeline step.

**Route aliases:** `/api/settings/vendor-rules` re-exports from `/api/vendor-rules`. Both paths are equivalent.

#### List Vendor Rules

**`GET /api/vendor-rules`**

| Property | Value |
|----------|-------|
| Source file | `frontend/src/app/api/vendor-rules/route.ts` |
| Auth | `requireAuthContext()` |
| Role | Any authenticated user |

**Response (200 OK):** Array of vendor rule objects.

```json
[
  {
    "id": "rule-uuid",
    "org_id": "org-uuid",
    "vendor_name": "Sysco Foods",
    "is_active": true,
    "field_mappings": {},
    "category_overrides": {
      "default": "Food - General",
      "Poultry": { "account": 5100, "sub_account": 10 },
      "Produce": { "account": 5200, "sub_account": 20 }
    },
    "approved_emails": ["invoices@sysco.com"],
    "created_at": "2026-02-01T00:00:00.000Z",
    "updated_at": "2026-03-01T00:00:00.000Z"
  }
]
```

#### Create Vendor Rule

**`POST /api/vendor-rules`**

| Property | Value |
|----------|-------|
| Auth | `requireAuthContext()` + `assertRole(["admin"])` |
| Role | `admin` only |
| Content-Type | `application/json` |

**Request body:**

```json
{
  "vendor_name": "Sysco Foods",
  "category": "Food - General",
  "is_active": true,
  "field_mappings": {},
  "category_overrides": {
    "default": "Food - General",
    "Poultry": { "account": 5100, "sub_account": 10 }
  },
  "approved_emails": ["invoices@sysco.com"]
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `vendor_name` | `string` | Yes | Non-empty vendor name |
| `category` | `string` | Yes | Default category (used in `category_overrides.default` if overrides not provided) |
| `is_active` | `boolean` | No | Defaults to `true` |
| `field_mappings` | `object` | No | Custom field mapping configuration |
| `category_overrides` | `object` | No | Category-to-GL-account mapping. Defaults to `{ default: category }` |
| `approved_emails` | `string[]` | No | Approved sender email addresses for email intake matching |

**Response (201 Created):** The created vendor rule object.

#### Update Vendor Rule

**`PUT /api/vendor-rules/{id}`**

| Property | Value |
|----------|-------|
| Auth | `requireAuthContext()` + `assertRole(["admin"])` |
| Role | `admin` only |
| Content-Type | `application/json` |

**Allowed fields:** `vendor_name`, `is_active`, `field_mappings`, `category_overrides`, `approved_emails`

**Response (200 OK):** The updated vendor rule object.

#### Delete Vendor Rule

**`DELETE /api/vendor-rules/{id}`**

| Property | Value |
|----------|-------|
| Auth | `requireAuthContext()` + `assertRole(["admin"])` |
| Role | `admin` only |

**Response (200 OK):**

```json
{ "success": true }
```

---

## Backend Worker Endpoints

The processing worker is a FastAPI application deployed on Cloud Run. It receives work via Pub/Sub push subscriptions and does not accept direct user requests.

> **Source file:** `workers/src/main.py`

### GET /health

Health check endpoint for Cloud Run liveness/readiness probes.

**Response (200 OK):**

```json
{ "status": "ok" }
```

No authentication required. Used by Cloud Run infrastructure.

### POST /process

Pub/Sub push endpoint. Receives one invoice processing message per request.

**Authentication:** Google Cloud Pub/Sub push authentication (service-to-service IAM). Not accessible to external callers.

**Request body (Pub/Sub push envelope):**

```json
{
  "message": {
    "data": "<base64-encoded JSON payload>",
    "messageId": "1234567890",
    "publishTime": "2026-03-09T10:00:00.000Z"
  },
  "subscription": "projects/project-id/subscriptions/invoice-processing-sub"
}
```

**Decoded message payload (`message.data` after base64 decode):**

```json
{
  "invoice_id": "b88910e2-84e8-4066-8daa-c61f38ed63d4",
  "org_id": "org-uuid",
  "attempt": 1,
  "source": "web_upload"
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `invoice_id` | `string` | Yes | UUID of the invoice to process |
| `org_id` | `string` | Yes | Organization UUID (for DB scoping) |
| `attempt` | `integer` | No | Processing attempt number (default: 1) |
| `source` | `string` | No | Ingestion source: `web_upload`, `email`, or `retry` |

**Response status code semantics (for Pub/Sub retry behavior):**

| Code | Meaning | Pub/Sub Behavior |
|------|---------|-----------------|
| `200` | Success OR permanent failure | Message is **acked** (removed from queue) |
| `500` | Transient/retryable failure | Message is **nacked** (Pub/Sub retries with backoff) |

**Error classification:**

| Exception Type | HTTP Response | Retry? | Description |
|----------------|--------------|--------|-------------|
| `RetryableError` / `ProviderError` | `500` | Yes | External provider failure (OCR, LLM, GCS) |
| `PermanentError` / `ExtractionError` | `200` | No | Unrecoverable error (bad data, unparseable extraction) |
| `InvoiceValidationError` | `200` | No | Data validation failure (invoice marked `ready_for_review` with warnings) |
| Unhandled `Exception` | `200` | No | Unexpected error (acked to prevent infinite retry) |

> **Source file:** `workers/src/domain/exceptions.py`

**Pipeline steps executed (in order):**

| Step | Weight | Description |
|------|--------|-------------|
| RotatePdf | 5% | Fix PDF page orientation |
| OCR | 28% | Extract text via Cloud Vision API |
| Extract | 20% | Structured data extraction via Gemini LLM |
| VerifyDocument | 5% | Non-invoice detection |
| DuplicateCheck | 5% | Advisory-lock-based vendor+invoice# matching |
| Validate | 7% | Totals and required field validation |
| RepairPricing | 5% | Conditional re-extraction for misaligned pricing |
| Classify | 25% | GL category assignment via Gemini + vendor rules |

Each step is idempotent and checks completion state before executing.

---

## Pub/Sub Contract

Pub/Sub is the asynchronous bridge between the ingestion layer (frontend upload or email intake) and the processing worker.

> **Publisher source files:**
> - Frontend: `frontend/src/lib/gcp/pubsub.ts`
> - Worker/Email: `workers/src/adapters/pubsub_publisher.py`

### Topic

| Property | Value |
|----------|-------|
| Topic name | `invoice-processing` (configurable via `PUBSUB_TOPIC` env var) |
| Full path | `projects/{GCP_PROJECT_ID}/topics/{PUBSUB_TOPIC}` |
| Subscription type | Push (to worker's `/process` endpoint) |

### Message Format

Messages are published as JSON-encoded bytes. Pub/Sub delivers them base64-encoded in the push envelope.

```json
{
  "invoice_id": "b88910e2-84e8-4066-8daa-c61f38ed63d4",
  "org_id": "org-uuid",
  "attempt": 1,
  "source": "web_upload"
}
```

**Domain event model:** `workers/src/domain/events.py` -> `PubSubMessage`

```python
@dataclass
class PubSubMessage:
    invoice_id: str
    org_id: str
    attempt: int = 1
    source: str = "web_upload"
```

### Source Values

| Value | Published By | Description |
|-------|-------------|-------------|
| `web_upload` | Frontend upload route | User uploaded via dashboard |
| `email` | Email intake job | PDF extracted from email attachment |
| `retry` | Frontend retry route | User-initiated reprocessing |

### Retry Policy

Pub/Sub retries are controlled by the push subscription's retry policy and the worker's HTTP response codes:

- **200 response:** Message acked. No retry.
- **500 response:** Message nacked. Pub/Sub retries with exponential backoff.
- **Worker timeout:** If Cloud Run times out (default: 300s), Pub/Sub considers it a failure and retries.

The worker also implements **stale lock detection** (`stale_lock_minutes: 15`): if a processing job has been running for longer than 15 minutes, it is marked as failed and the lock is released so a retry can proceed.

### Ordering

Messages are **not ordered**. Each message is independent and identified by `invoice_id`. The worker uses PostgreSQL advisory locks and processing job locks to prevent concurrent processing of the same invoice.

---

## Webhook Contracts

### Clerk User Sync Webhook

**`POST /api/webhooks/clerk`**

Receives webhook events from Clerk for user lifecycle synchronization.

> **Source file:** `frontend/src/app/api/webhooks/clerk/route.ts`

**Authentication:** Svix signature verification via `@clerk/backend/webhooks`. Supports multiple signing secrets (dev, prod, legacy) tried in sequence.

**No Clerk JWT or `requireAuthContext()` is used** -- this endpoint is called by Clerk's infrastructure, not by authenticated users.

**Handled event types:**

| Event | Action |
|-------|--------|
| `user.created` | Looks up pre-created user by email. Links Clerk identity (`clerk_dev_id` or `clerk_prod_id`) to existing user row. Sets `display_name`. **Does not create new users** (invite-only system). |
| `user.updated` | Updates `email`, `display_name` on the matching user row. |
| `user.deleted` | Sets `is_active = false` on the matching user row (soft delete). |

**Environment-aware identity column:**

| Clerk Environment | Identity Column | Legacy Column |
|-------------------|----------------|---------------|
| `dev` | `clerk_dev_id` | `external_id` (also set) |
| `prod` | `clerk_prod_id` | -- |

**Response (200 OK):**

```json
{ "received": true }
```

Always returns 200 to prevent Clerk from retrying, even if processing encounters errors (errors are logged but not surfaced to the webhook caller).

**Error responses:**

| Code | Condition |
|------|-----------|
| `400` | Webhook signature verification failed |

---

## Response Patterns

### Frontend Route Responses

Frontend API routes return **flat JSON objects** (not envelope-wrapped). The response shape varies by endpoint:

**Success patterns:**

```json
// Single resource (e.g., invoice update, approve)
{ "id": "...", "status": "...", "vendor_name": "...", ... }

// Upload result
{ "uploaded": 2, "skipped_duplicates": 0, "failed": 0, "invoiceIds": [...], "results": [...] }

// Simple acknowledgment
{ "success": true }

// Status check
{ "id": "...", "status": "...", "progress": 65, ... }

// History
{ "history": [...] }

// Settings
{ "organization": {...}, "locations": [...] }

// List (vendor rules)
[ {...}, {...} ]
```

**Error pattern:**

```json
// Simple error
{ "error": "Human-readable error message" }

// Structured error (used by settings, export, and auth routes)
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable error message"
  }
}

// Structured error with details
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable error message",
    "details": ["validation detail 1", "validation detail 2"]
  }
}
```

### Worker Responses

The worker returns plain text responses, not JSON. The HTTP status code is the contract:

- `200` with body `"OK"`, `"No message data"`, `"Invalid message"`, or error string
- `500` with body containing the retryable error message

---

## Status Vocabulary

### Invoice Statuses

Defined in `workers/src/domain/enums.py` -> `InvoiceStatus`:

| Status | Description | Terminal? |
|--------|-------------|-----------|
| `uploaded` | File stored in GCS but not yet queued for processing | No |
| `queued` | Processing message published to Pub/Sub; awaiting worker pickup | No |
| `processing` | Worker actively running the pipeline | No |
| `ready_for_review` | Pipeline complete; awaiting human review | Yes* |
| `failed` | Pipeline or processing error; may be retried | Yes* |
| `cancelled` | Manually cancelled by user or confirmed as duplicate | Yes |
| `approved` | Reviewed and approved by human | Yes* |
| `exported` | XLSX generated and downloaded | Yes |

\* Can transition further: `ready_for_review` -> `approved` -> `exported`; `failed` -> `queued` (via retry).

### Status Transitions

```
uploaded ──▶ queued ──▶ processing ──▶ ready_for_review ──▶ approved ──▶ exported
                           │                                    │
                           ▼                                    │
                         failed ◀───────────────────────────────┘
                           │                              (manual cancel)
                           ▼
                         queued (via retry)

Any non-cancelled status ──▶ cancelled (via manual cancel or duplicate confirmation)
```

### Duplicate Statuses

| Status | Description |
|--------|-------------|
| `unchecked` | Default. Duplicate check has not run or was reset. |
| `none` | Checked; no duplicates found. |
| `suspected` | Matching vendor+invoice# found. Flagged for human review. |
| `dismissed` | Human reviewed and dismissed the duplicate warning. |
| `confirmed_duplicate` | Human confirmed as duplicate. Invoice cancelled. |

### Processing Stages

Defined in `workers/src/domain/enums.py` -> `ProcessingStage`:

| Stage | Pipeline Step |
|-------|--------------|
| `rotate_pdf` | PDF orientation correction |
| `ocr` | Text extraction via Cloud Vision |
| `extraction` | Structured data extraction via Gemini |
| `verification` | Non-invoice document detection |
| `duplicate_check` | Vendor + invoice number matching |
| `validation` | Totals and field validation |
| `classification` | GL category and account assignment |
| `repair_pricing` | Price repair and correction |

### Processing Job Statuses

Defined in `workers/src/domain/enums.py` -> `JobStatus`:

| Status | Description |
|--------|-------------|
| `pending` | Job created, awaiting worker pickup |
| `running` | Worker has acquired the lock and is processing |
| `completed` | Pipeline finished successfully |
| `failed` | Pipeline failed (error message recorded) |

---

## Error Handling

### HTTP Status Codes Used

| Code | Meaning | When Used |
|------|---------|-----------|
| `200` | OK | Successful reads, updates, acknowledgments |
| `201` | Created | Successful upload (at least one file queued), vendor rule creation |
| `400` | Bad Request | Invalid input, wrong status for operation, missing required fields |
| `401` | Unauthorized | No valid Clerk session |
| `403` | Forbidden | User not provisioned, wrong role, location access violation |
| `404` | Not Found | Invoice/rule/org not found |
| `422` | Unprocessable Entity | Missing semantic preconditions (e.g., no vendor name for duplicate check) |
| `500` | Internal Server Error | Database failures, GCS failures, Pub/Sub failures |

### Error Code Constants

Used in structured error responses from the auth layer:

| Code | Description |
|------|-------------|
| `UNAUTHORIZED` | No valid Clerk session token |
| `ACCESS_NOT_PROVISIONED` | Clerk user exists but no active app user record |
| `AUTH_CONTEXT_LOAD_FAILED` | Database error loading user context |
| `FORBIDDEN_ROLE` | User's role is not in the allowed set for this operation |
| `LOCATION_SCOPE_REQUIRED` | Non-admin user has no location assignment |
| `LOCATION_SCOPE_VIOLATION` | Non-admin user attempted to access a different location |

### Worker Error Hierarchy

Defined in `workers/src/domain/exceptions.py`:

```
WorkerError
├── RetryableError          → 500 (Pub/Sub retries)
│   └── ProviderError       → 500 (external service failure)
├── PermanentError          → 200 (ack, no retry)
│   └── ExtractionError     → 200 (LLM returned bad data)
└── InvoiceValidationError  → 200 (soft validation, invoice still ready_for_review)
```

---

## Authentication & Authorization

### Authentication Flow

1. User authenticates via Clerk (browser session or JWT)
2. Every frontend API route calls `requireAuthContext()` as its first operation
3. `requireAuthContext()`:
   - Extracts `userId` from Clerk's `auth()` helper
   - Queries `users` table to find the app user matching the Clerk ID (`external_id`, `clerk_dev_id`, or `clerk_prod_id`)
   - Verifies the user is active (`is_active = true`)
   - Returns an `AuthContext` containing: `clerkUserId`, `appUserId`, `orgId`, `role`, `locationId`, and an RLS-scoped Supabase client

> **Source file:** `frontend/src/lib/authz.ts`

### AuthContext Shape

```typescript
type AuthContext = {
  clerkUserId: string;    // Clerk's user ID
  appUserId: string;      // App user UUID (from users table)
  orgId: string;          // Organization UUID
  role: UserRole;         // "admin" | "manager" | "staff"
  locationId: string | null;  // Assigned location (null for admins)
  supabase: SupabaseClient;   // RLS-scoped client (org-level)
};
```

### Role-Based Access

| Role | Capabilities |
|------|-------------|
| `admin` | Full access. Can access all locations. Can manage settings and vendor rules. |
| `manager` | Can approve, export, retry, cancel, resolve duplicates. Scoped to assigned location. |
| `staff` | Can view, upload, edit invoices. Scoped to assigned location. |

### Location Scoping

- **Admins:** Can access invoices across all locations
- **Non-admins:** Can only access invoices in their assigned location (`context.locationId`)
- `assertLocationAccess()` enforces this on every invoice-specific route by comparing the invoice's `location_id` against the user's `locationId`

### Headers Required

All frontend API calls require the Clerk session cookie or `Authorization: Bearer <jwt>` header. The Next.js middleware handles session resolution automatically for server-side routes.

### Worker Authentication

The processing worker does not use Clerk authentication. It authenticates via:
- **Pub/Sub push:** Google Cloud IAM verifies the push subscription's service account
- **Database access:** Service role key (`SUPABASE_SERVICE_ROLE_KEY`) bypasses RLS

---

## Integration Patterns

### Upload-to-Processing Flow

```
1. Client → POST /api/invoices/upload (multipart/form-data)
2. Frontend route:
   a. Validates files (type, size, count)
   b. Checks file hash for duplicates (72h window)
   c. Uploads PDF to GCS: invoices/{invoice_id}/{filename}
   d. INSERTs invoice row (status: queued)
   e. INSERTs processing_jobs row (status: pending)
   f. Publishes Pub/Sub message: { invoice_id, org_id, attempt: 1, source: "web_upload" }
   g. Returns results array to client
3. Client → polls GET /api/invoices/{id}/status every 2s
4. Pub/Sub → pushes to worker POST /process
5. Worker:
   a. Decodes Pub/Sub envelope
   b. Acquires processing lock (via RPC)
   c. Runs 8-step pipeline (updating progress/stage in DB after each step)
   d. Sets final status: ready_for_review | failed
   e. Returns 200 (ack) or 500 (retry)
6. Client polling detects terminal status → stops polling → refreshes full invoice data
```

### Review-to-Export Flow

```
1. User reviews invoice in UI (data pre-populated by pipeline)
2. User edits fields → PUT /api/invoices/{id} (updates metadata + line items)
3. User approves → POST /api/invoices/{id}/approve (status: approved)
4. User exports → POST /api/invoices/{id}/export (returns XLSX, status: exported)
```

### Email Intake Flow

```
1. Cloud Scheduler → triggers email intake Cloud Run Job (every 5 min)
2. Job connects to IMAP, finds emails matching subject filter
3. For each email:
   a. Deduplicates by message_id and file hash
   b. For each PDF attachment:
      - Uploads to GCS
      - INSERTs invoice row (source: "email")
      - Publishes Pub/Sub message: { invoice_id, org_id, attempt: 1, source: "email" }
4. Processing continues via worker (same as web upload)
```

### Supabase Client Scoping

Two Supabase client types are used:

| Client | Created By | RLS | Used For |
|--------|-----------|-----|----------|
| **Server client** (RLS-scoped) | `createServerClient()` | Yes | All user-facing reads and writes. Automatically scoped to the user's org. |
| **Admin client** (service role) | `createAdminClient()` | No | Operations that must bypass RLS: hard deletes (CASCADE), advisory locks, webhook user sync |

The worker uses a service role client exclusively (no RLS), as it operates on behalf of the system, not a specific user.

---

## Rate Limiting & Quotas

### Application-Level Limits

| Limit | Value | Enforced By |
|-------|-------|-------------|
| Max files per upload | 20 | Frontend upload route |
| Max file size | 10 MB | Frontend upload route |
| Accepted file types | PDF, PNG, JPG, TIFF | Frontend upload route |
| Dedup window | 72 hours | File hash check in upload route |
| Stale lock timeout | 15 minutes | Worker pipeline orchestrator |
| Batch export page size | 300 invoices per DB query | Category export route |

### Infrastructure Limits

| Resource | Limit | Notes |
|----------|-------|-------|
| Cloud Run request timeout | 300s (default) | Processing worker step timeout also 300s |
| Pub/Sub push retry | Exponential backoff | Controlled by subscription config |
| Gemini API | Per-project quota | Rate limited by Google |
| Cloud Vision API | Per-project quota | Rate limited by Google |
| GCS | Per-bucket limits | Standard GCS quotas apply |
| Supabase | Connection pool | Configured via `timeout_supabase: 30s` |

### Adapter Resilience Configuration

Configured in `workers/src/config.py`:

| Setting | Default | Description |
|---------|---------|-------------|
| `adapter_max_retries` | 3 | Max retries per external call (OCR, LLM, GCS) |
| `adapter_retry_min_wait` | 1.0s | Minimum backoff between retries |
| `adapter_retry_max_wait` | 10.0s | Maximum backoff between retries |
| `timeout_gemini` | 90s | Per-call timeout for Gemini LLM |
| `timeout_vision_ocr` | 120s | Per-call timeout for Cloud Vision OCR |
| `timeout_gcs` | 30s | Per-call timeout for GCS operations |
| `timeout_supabase` | 30s | Per-call timeout for Supabase queries |
| `timeout_step` | 300s | Per-pipeline-step timeout |

---

## Appendix: Domain Models

### InvoiceRecord

> **Source file:** `workers/src/domain/models.py`

| Field | Type | Description |
|-------|------|-------------|
| `id` | `str` | UUID primary key |
| `org_id` | `str` | Organization UUID |
| `location_id` | `str \| None` | Location UUID |
| `status` | `str` | Invoice status (see [Status Vocabulary](#status-vocabulary)) |
| `source` | `str` | `web_upload` or `email` |
| `original_filename` | `str` | Original uploaded filename |
| `stored_path` | `str` | GCS path: `invoices/{id}/{filename}` |
| `file_hash` | `str \| None` | SHA-256 hash for deduplication |
| `processing_stage` | `str \| None` | Current pipeline step |
| `vendor_name` | `str \| None` | Extracted vendor name |
| `invoice_number` | `str \| None` | Extracted invoice number |
| `invoice_date` | `str \| None` | Extracted invoice date |
| `total_amount` | `float \| None` | Extracted total amount |
| `metadata` | `dict` | Flexible JSONB for extraction details, export info, etc. |
| `raw_text` | `str \| None` | OCR-extracted raw text |
| `confidence_scores` | `dict \| None` | Per-step confidence scores |
| `error_message` | `str \| None` | Error details if failed |
| `progress` | `int` | 0-100 pipeline progress |
| `duplicate_status` | `str` | Duplicate detection status |
| `duplicate_of` | `str \| None` | UUID of the suspected original invoice |
| `duplicate_group_id` | `str \| None` | Group UUID linking all related duplicates |
| `has_total_mismatch` | `bool` | Whether line item sum diverges from total_amount |
| `is_non_invoice` | `bool` | Whether document was detected as not an invoice |

### LineItem

| Field | Type | Description |
|-------|------|-------------|
| `id` | `str` | UUID primary key |
| `invoice_id` | `str` | Parent invoice UUID |
| `sort_order` | `int` | Display order |
| `quantity` | `float \| None` | Item quantity |
| `size` | `str \| None` | Size descriptor |
| `unit` | `str \| None` | Unit of measure |
| `description` | `str \| None` | Item description |
| `item_code` | `str \| None` | Vendor item/SKU code |
| `unit_price` | `float \| None` | Price per unit |
| `extended_price` | `float \| None` | quantity * unit_price |
| `tax_amount` | `float \| None` | Tax for this line |
| `category` | `str \| None` | GL category (assigned by classify step or manually) |
| `account` | `int \| None` | GL account number |
| `sub_account` | `int \| None` | GL sub-account number |
| `extra` | `dict` | Flexible JSONB for additional fields |

### PubSubMessage

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `invoice_id` | `str` | -- | Invoice to process |
| `org_id` | `str` | -- | Organization context |
| `attempt` | `int` | `1` | Processing attempt number |
| `source` | `str` | `"web_upload"` | Origin of the processing request |
