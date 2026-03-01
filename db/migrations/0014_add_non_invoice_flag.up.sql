-- Migration 0014: Add is_non_invoice flag and 'verification' processing stage.
--
-- The VerifyDocumentStep runs after extraction to detect non-invoice PDFs
-- (menus, packing slips, POs, etc.). When flagged, downstream invoice-only
-- steps (DuplicateCheck, Classify, Validate) are skipped.
BEGIN;

-- 1. Add is_non_invoice column
ALTER TABLE invoices
  ADD COLUMN is_non_invoice boolean NOT NULL DEFAULT false;

-- 2. Update processing_stage CHECK to include 'verification'
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_processing_stage_check;
ALTER TABLE invoices ADD CONSTRAINT invoices_processing_stage_check
  CHECK (processing_stage IS NULL OR processing_stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'verification',
    'duplicate_check', 'validation', 'classification'
  ));

ALTER TABLE processing_jobs DROP CONSTRAINT IF EXISTS processing_jobs_stage_check;
ALTER TABLE processing_jobs ADD CONSTRAINT processing_jobs_stage_check
  CHECK (stage IS NULL OR stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'verification',
    'duplicate_check', 'validation', 'classification', 'export'
  ));

COMMIT;
