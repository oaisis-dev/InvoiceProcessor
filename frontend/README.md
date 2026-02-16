# InvoiceProcessor Frontend

Next.js App Router frontend for Invoice Intelligence. This UI handles upload + live processing status, invoice list filtering, and invoice review/correction workflows.

## Local Development

```bash
npm ci
npm run dev
```

App runs at [http://localhost:3000](http://localhost:3000).

## Core User Workflows

### 1) Upload + Progress Tracking

- Upload supports PDF files only, max 20 files per batch, max 10 MB per file.
- The upload UI keeps per-file cards visible after submit (including mixed outcomes).
- `POST /api/invoices/upload` response supports:
  - Compatibility: `uploaded`, `invoiceIds`
  - Per-file outcomes: `results[]` with `id`, `file_id`, `filename`, `status`, `reason`
- Accepted files are polled through `GET /api/invoices/{id}/status` every 2s.
- Polling stops on terminal status (`ready_for_review`, `failed`, `cancelled`, `approved`, `exported`), timeout, or repeated polling failure.
- `ready_for_review` cards provide direct navigation to `/invoices/{id}`.

### 2) All Invoices Filters

`/invoices` supports URL-driven filters and pagination:

- `status` (all 8 canonical statuses)
- `search`
- `vendor`
- `source`
- `duplicateStatus`
- `dateFrom`
- `dateTo`
- `page`
- `limit`

Status labels and variants are centralized in `src/lib/invoice-status.ts` and shared between list + detail views.

### 3) Invoice Review + Save UX

- Review page uses a draft model with baseline snapshot + editable draft.
- Inline metadata + line-item edits mark the page as dirty with visible unsaved indicators.
- Save lifecycle is explicit: `idle`, `dirty`, `saving`, `saved`, `error`.
- Save persists metadata and `line_items` in one request:
  - `PUT /api/invoices/{id}` with a full `line_items` replacement payload.
- Save success/error states are rendered inline in the review page (not only toasts).

## Verification Commands

```bash
npm test
npm run lint
rm -rf .next && npx tsc --noEmit
rm -rf .next && npm run build
```

If full-suite test timing is noisy on your machine, keep `npm test` as the primary gate (the repository uses a 15s Vitest timeout to reduce parallel-run flakes).
