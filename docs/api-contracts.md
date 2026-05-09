# API Contracts

> Status note (March 11, 2026): this document is the contract reference for the current frontend + workers system. Runtime auth is Clerk + Supabase. Older docs that describe Supabase Auth as the active sign-in provider are historical and should not override the current implementation.

This document defines the canonical API response contracts for Invoice Intelligence. OpenAPI generated from the FastAPI worker service is the source of truth. Frontend types are generated from `docs/openapi.json`.

## Response Envelope
All JSON endpoints return:

```json
{
  "data": { "...": "..." },
  "meta": {
    "pagination": {
      "total": 123,
      "skip": 0,
      "limit": 20,
      "has_more": true
    }
  }
}
```

`meta` is optional and present only when pagination applies.

## Status Vocabulary
Canonical invoice statuses (used across API + UI):
- `uploaded`
- `queued`
- `processing`
- `ready_for_review`
- `failed`
- `cancelled`
- `approved`
- `exported`

Legacy values are normalized at the API boundary (for example, `pushed_to_excel` -> `exported`).

## Endpoints

### Dashboard
- `GET /api/dashboard/stats` -> `ApiResponse<DashboardStats>`

### Invoices
- `GET /api/invoices` -> `ApiResponse<InvoiceSummary[]>` + `meta.pagination`
- `GET /api/invoices/{id}` -> `ApiResponse<InvoiceDetail>`
- `GET /api/invoices/{id}/status` -> `InvoiceStatusPayload` (frontend BFF route)
- `POST /api/invoices/upload` -> `UploadResult` (frontend BFF route)
- `POST /api/invoices/{id}/approve` -> `ApiResponse<ApproveResult>`
- `POST /api/invoices/{id}/export` -> file download (status set/kept as `exported`)

### Upload Contract (`POST /api/invoices/upload`)

Frontend uses the Next.js route handler contract below (not envelope-wrapped):

```json
{
  "uploaded": 2,
  "invoiceIds": [
    "b88910e2-84e8-4066-8daa-c61f38ed63d4",
    "7d20a5dc-eb88-4de1-88e8-c91d2ef04960"
  ],
  "results": [
    {
      "fileName": "invoice-a.pdf",
      "invoiceId": "b88910e2-84e8-4066-8daa-c61f38ed63d4",
      "status": "queued"
    },
    {
      "fileName": "invoice-b.pdf",
      "status": "failed",
      "error": "Invalid PDF file"
    }
  ]
}
```

Notes:
- `uploaded` and `invoiceIds` remain for backward compatibility.
- `results[]` is deterministic per file and should be used for partial success handling in UI.
- `results[].status` supports `queued | failed`.

### Status Polling Contract (`GET /api/invoices/{id}/status`)

Frontend polls this route every 2 seconds for non-terminal uploads:

```json
{
  "id": "b88910e2-84e8-4066-8daa-c61f38ed63d4",
  "status": "processing",
  "progress": 65,
  "processing_stage": "ocr",
  "error_message": null,
  "updated_at": "2026-02-16T10:15:00.000Z"
}
```

Notes:
- Route is RLS-scoped by current user/org context.
- Polling stops in frontend once status is terminal (`ready_for_review`, `failed`, `approved`, `exported`, `cancelled`).
- `error_message` should be rendered per-file when present.

### Export Semantics (`POST /api/invoices/{id}/export`)

- Accepted source statuses: `approved`, `exported`
- `approved -> exported`: first export transition
- `exported -> exported`: re-export path (idempotent record semantics)
- Persistence semantics: update existing invoice row and refresh `exported_at`; do not append/create additional invoice rows for the same invoice
- Audit log payload includes a `re_export` marker and `previous_status`

#### Invoice List Query Examples

- Full list, first page:
  - `GET /api/invoices`
- Filter by status:
  - `GET /api/invoices?status=ready_for_review`
- Filter by vendor + date range:
  - `GET /api/invoices?vendor=Sysco&dateFrom=2026-01-01&dateTo=2026-01-31`
- Combine search/source/duplicate filters:
  - `GET /api/invoices?search=INV-120&source=email&duplicateStatus=suspected`
- Paginate with filters:
  - `GET /api/invoices?status=processing&page=2&limit=25`

### Processing History
- `GET /api/processing-history` -> `ApiResponse<ProcessingHistoryRecord[]>` + `meta.pagination`

## OpenAPI Export
Generate OpenAPI JSON:

```bash
# No committed export helper exists yet.
# If the FastAPI contract changes, regenerate docs/openapi.json from the
# current worker app in the same change, or add/update an export helper.
```

## Type Generation
Generate TypeScript types:

```bash
bunx openapi-typescript docs/openapi.json -o frontend/src/types/api-contracts.ts
```

## Contract Types
Use `frontend/src/types/contracts.ts` for convenient aliases to generated types.
