# Audit Log Events

This document captures the normalized audit taxonomy and timeline behavior for OAI-27.

## Canonical Actions

- `invoice_uploaded`
- `invoice_upload_skipped_duplicate`
- `invoice_corrected`
- `invoice_approved`
- `invoice_exported`
- `settings_updated`
- `vendor_rule_created`
- `vendor_rule_updated`
- `vendor_rule_deleted`
- `location_backfill_applied`

## Event Coverage

- Upload API (`/api/invoices/upload`):
  - `invoice_uploaded` when queued.
  - `invoice_upload_skipped_duplicate` when pre-queue hash dedupe blocks processing.
- Invoice review/update API (`/api/invoices/[id]`):
  - `invoice_corrected` for manual field/line-item edits and manual cancellation.
- Invoice approve/export APIs:
  - `invoice_approved`, `invoice_exported`.
- Settings API (`/api/settings` PUT):
  - `settings_updated`.
- Vendor rules APIs:
  - `vendor_rule_created`, `vendor_rule_updated`, `vendor_rule_deleted`.
- Data backfill operations:
  - `location_backfill_applied` entries inserted as immutable migration evidence.

## Invoice Timeline Endpoint

- Route: `GET /api/invoices/{id}/history`
- Scope:
  - Admin: all org locations.
  - Staff/Manager: assigned location only.
- Response:
  - Chronological audit entries for that invoice.
  - Includes actor summary (`id`, `email`, `display_name`) when available.
- UI:
  - Invoice detail page renders a `Processing Timeline` section.
  - Empty state text: `No history yet for this invoice.`
