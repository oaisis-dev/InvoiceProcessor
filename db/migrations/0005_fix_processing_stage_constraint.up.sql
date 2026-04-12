-- Migration 0005: Fix processing_stage CHECK constraint to include rotate_pdf
BEGIN;

-- Fix invoices table constraint
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_processing_stage_check;
ALTER TABLE invoices ADD CONSTRAINT invoices_processing_stage_check
CHECK (processing_stage IS NULL OR processing_stage IN ('rotate_pdf', 'ocr', 'extraction', 'validation', 'classification'));

-- Fix processing_jobs table constraint
ALTER TABLE processing_jobs DROP CONSTRAINT IF EXISTS processing_jobs_stage_check;
ALTER TABLE processing_jobs ADD CONSTRAINT processing_jobs_stage_check
CHECK (stage IS NULL OR stage IN ('rotate_pdf', 'ocr', 'extraction', 'validation', 'classification', 'export'));

COMMIT;
