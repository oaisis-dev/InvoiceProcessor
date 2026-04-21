-- Migration 0015: Add verification and repair_pricing to processing_stage CHECK constraints.
BEGIN;

ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_processing_stage_check;
ALTER TABLE invoices ADD CONSTRAINT invoices_processing_stage_check
  CHECK (processing_stage IS NULL OR processing_stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'verification', 'duplicate_check',
    'validation', 'repair_pricing', 'classification'
  ));

ALTER TABLE processing_jobs DROP CONSTRAINT IF EXISTS processing_jobs_stage_check;
ALTER TABLE processing_jobs ADD CONSTRAINT processing_jobs_stage_check
  CHECK (stage IS NULL OR stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'verification', 'duplicate_check',
    'validation', 'repair_pricing', 'classification', 'export'
  ));

COMMIT;
