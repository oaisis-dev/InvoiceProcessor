-- Rollback migration 0014: Remove is_non_invoice flag and 'verification' stage.
BEGIN;

ALTER TABLE invoices DROP COLUMN IF EXISTS is_non_invoice;

-- Restore previous processing_stage CHECK (without 'verification')
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_processing_stage_check;
ALTER TABLE invoices ADD CONSTRAINT invoices_processing_stage_check
  CHECK (processing_stage IS NULL OR processing_stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'duplicate_check',
    'validation', 'classification'
  ));

ALTER TABLE processing_jobs DROP CONSTRAINT IF EXISTS processing_jobs_stage_check;
ALTER TABLE processing_jobs ADD CONSTRAINT processing_jobs_stage_check
  CHECK (stage IS NULL OR stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'duplicate_check',
    'validation', 'classification', 'export'
  ));

COMMIT;
