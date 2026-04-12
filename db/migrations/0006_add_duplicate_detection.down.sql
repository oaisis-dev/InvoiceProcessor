-- Migration 0006 (down): Remove duplicate invoice detection.
BEGIN;

-- Drop advisory lock functions
DROP FUNCTION IF EXISTS advisory_unlock_invoice_dedup(BIGINT);
DROP FUNCTION IF EXISTS advisory_lock_invoice_dedup(BIGINT);

-- Revert processing_stage constraints
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_processing_stage_check;
ALTER TABLE invoices ADD CONSTRAINT invoices_processing_stage_check
  CHECK (processing_stage IS NULL OR processing_stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'validation', 'classification'
  ));

ALTER TABLE processing_jobs DROP CONSTRAINT IF EXISTS processing_jobs_stage_check;
ALTER TABLE processing_jobs ADD CONSTRAINT processing_jobs_stage_check
  CHECK (stage IS NULL OR stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'validation', 'classification', 'export'
  ));

-- Drop indexes
DROP INDEX IF EXISTS idx_invoices_duplicate_status;
DROP INDEX IF EXISTS idx_invoices_duplicate_group;
DROP INDEX IF EXISTS idx_invoices_org_vendor_number;

-- Drop columns (reverse order of addition)
ALTER TABLE invoices
  DROP COLUMN IF EXISTS duplicate_group_id,
  DROP COLUMN IF EXISTS duplicate_of,
  DROP COLUMN IF EXISTS duplicate_status;

COMMIT;
