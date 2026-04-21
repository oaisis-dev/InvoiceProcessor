-- 0056_multi_invoice_siblings.sql
--
-- Support for multi-invoice PDFs: one uploaded file can produce N invoice rows.
--
-- When the OCR service segments a PDF into multiple invoices, the worker
-- reuses the original invoice row for the first segment and inserts new
-- sibling rows for segments 2..N. Siblings point at the root via
-- `parent_invoice_id`. Per-invoice page range is stored in `metadata.source_pages`.
--
-- Root / single-invoice rows: parent_invoice_id IS NULL (existing + future).
-- Sibling rows: parent_invoice_id = <root invoice id>.

ALTER TABLE invoices
  ADD COLUMN parent_invoice_id UUID NULL
    REFERENCES invoices(id) ON DELETE SET NULL;

-- Fast sibling lookup (e.g. "show me all siblings of this invoice's parent").
CREATE INDEX IF NOT EXISTS idx_invoices_parent_invoice_id
  ON invoices(parent_invoice_id)
  WHERE parent_invoice_id IS NOT NULL;

COMMENT ON COLUMN invoices.parent_invoice_id IS
  'When an uploaded PDF contains multiple invoices, siblings reference the '
  'first/root invoice row. NULL for single-invoice files and for the root '
  'of a multi-invoice batch. See db/migrations/0056_multi_invoice_siblings/migration.sql.';
