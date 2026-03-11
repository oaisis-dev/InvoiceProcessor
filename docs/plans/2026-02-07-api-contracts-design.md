# API Contracts and Data Model Alignment Design

> Historical note (March 11, 2026): this is a design artifact from the contract-alignment phase. Treat `docs/api-contracts.md`, `docs/openapi.json`, and the current implementation as the runtime source of truth.

Date: 2026-02-07
Owner: yaw
Status: Draft (validated)

## Summary
Define OpenAPI-first, contract-driven responses for dashboard stats, invoices list/detail, processing history, status, upload, approve, and export. Standardize JSON responses with a shared envelope and normalize the invoice status vocabulary across backend and frontend.

## Goals
- OpenAPI is the source of truth for JSON payload shapes.
- Backend and frontend types stay synchronized through generated TypeScript types.
- All JSON endpoints return a consistent `ApiResponse<T>` envelope.
- Status vocabulary is normalized to the PRD flow.

## Non-Goals
- Replacing Mongo with Postgres.
- Introducing new UI flows or dashboards.
- Refactoring the entire data access layer.

## Status Vocabulary
Canonical statuses used everywhere:
- `uploaded`
- `queued`
- `processing`
- `ready_for_review`
- `failed`
- `cancelled`
- `approved`
- `exported`

Legacy values will be normalized at the API boundary (example: `pushed_to_excel` -> `exported`).

## API Envelope
All JSON endpoints return the same response envelope:

```
ApiResponse<T> = {
  data: T
  meta?: Record<string, unknown>
}
```

Error payloads use:

```
ApiError = {
  error: {
    code: string
    message: string
    details?: unknown
  }
}
```

## Contract Models
Primary models (OpenAPI response models):
- `DashboardStats`
- `InvoiceSummary`
- `InvoiceDetail`
- `ProcessingHistoryRecord`
- `InvoiceStatus`
- `UploadResult`

### DashboardStats
Fields are numeric counters for each status plus optional metrics when available:
- `total_invoices`
- `processed_today`
- `pending_review`
- `approved`
- `failed`
- `processing`
- `queued`
- `uploaded`
- `cancelled`
- `exported`
- `total_amount` (nullable)
- `avg_processing_time_minutes` (nullable)

### InvoiceSummary
Minimal fields for list views:
- `id`
- `invoice_id`
- `vendor_name`
- `invoice_date`
- `total_amount`
- `status`
- `confidence` (optional)

### InvoiceDetail
`InvoiceSummary` plus:
- `metadata` (raw invoice JSON, typed as `Record<string, unknown>`)
- `line_items` (array)
- `original_filename`
- `stored_filename`
- `processing_stage` (optional)
- `error_message` (optional)

### ProcessingHistoryRecord
Fields for history view:
- `id`
- `invoice_id`
- `vendor_name`
- `invoice_date`
- `processed_at` (optional)
- `total_amount` (optional)
- `confidence` (optional)
- `status`
- `destination` (optional)

### InvoiceStatus
- `id`
- `status`
- `processing_stage` (optional)
- `error_message` (optional)

### UploadResult
- `accepted`
- `rejected`
- `results` (per-file array with `id`, `filename`, `status`, `reason`)

## Endpoint Contracts
- `GET /api/dashboard/stats` -> `ApiResponse<DashboardStats>`
- `GET /api/invoices` -> `ApiResponse<InvoiceSummary[]>` + `meta.pagination` with `total`, `skip`, `limit`, `has_more`
- `GET /api/invoices/{id}` -> `ApiResponse<InvoiceDetail>`
- `GET /api/processing-history` -> `ApiResponse<ProcessingHistoryRecord[]>` + pagination meta
- `GET /api/invoices/{id}/status` -> `ApiResponse<InvoiceStatus>`
- `POST /api/invoices/upload` -> `ApiResponse<UploadResult>`
- `POST /api/invoices/{id}/approve` -> `ApiResponse<{ id, status }>`
- `POST /api/invoices/{id}/export` -> file download, status set to `exported`

## Architecture Boundaries
- Persistence models (Mongo documents) are not returned directly.
- Mapping functions convert Mongo documents to contract models at the API boundary.
- Mapping functions live in a focused contract module (domain-specific names; no generic helpers).

## OpenAPI and Type Generation
- Define Pydantic response models for all JSON endpoints.
- Export OpenAPI JSON from `app.openapi()` to `docs/openapi.json` via a small script.
- Generate TypeScript types with `openapi-typescript` into `frontend/src/types/api-contracts.ts`.
- Commit generated types for deterministic diffs.

## Testing Strategy (TDD)
- For each route, add a contract test that asserts the envelope shape and required fields.
- Tests must fail first (red), then pass after minimal implementation (green).
- Tests use in-memory fixtures with db monkeypatching to avoid external dependencies.
- Frontend tests updated to consume `ApiResponse<T>` and canonical statuses.

## Verification
- Backend: `python -m pytest tests/ -v --tb=short`
- Frontend: `npm test` and `npx tsc --noEmit`
- Manual sanity: confirm generated OpenAPI + TS types match expected shapes.

## Risks and Mitigations
- Risk: Drift between backend and frontend types.
  - Mitigation: OpenAPI-first, generated types committed to repo.
- Risk: Legacy status strings leaking to UI.
  - Mitigation: normalize status in mapping functions and enforce via types/tests.

## Out-of-Scope Improvements
- Real-time status updates and data aggregation improvements.
- Replacing or migrating database schema.
