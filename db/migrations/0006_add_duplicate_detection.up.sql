-- Migration 0006: Add duplicate invoice detection columns, indexes, and constraint updates.
BEGIN;

-- 1. Add duplicate tracking columns to invoices
ALTER TABLE invoices
  ADD COLUMN duplicate_status TEXT NOT NULL DEFAULT 'unchecked'
    CHECK (duplicate_status IN (
      'unchecked',
      'none',
      'suspected',
      'confirmed_duplicate',
      'dismissed'
    )),
  ADD COLUMN duplicate_of UUID REFERENCES invoices(id) ON DELETE SET NULL,
  ADD COLUMN duplicate_group_id UUID;

-- 2. Index for fast duplicate lookups during pipeline
--    Uses LOWER() for case-insensitive matching
CREATE INDEX idx_invoices_org_vendor_number
  ON invoices (org_id, LOWER(vendor_name), LOWER(invoice_number))
  WHERE vendor_name IS NOT NULL
    AND invoice_number IS NOT NULL
    AND status NOT IN ('cancelled');

-- 3. Index for fetching duplicate groups in UI
CREATE INDEX idx_invoices_duplicate_group
  ON invoices (duplicate_group_id)
  WHERE duplicate_group_id IS NOT NULL;

-- 4. Index for dashboard duplicate count
CREATE INDEX idx_invoices_duplicate_status
  ON invoices (org_id, duplicate_status)
  WHERE duplicate_status = 'suspected';

-- 5. Update processing_stage CHECK to include 'duplicate_check'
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

-- 6. Advisory lock helper functions for duplicate detection race-condition safety
CREATE OR REPLACE FUNCTION advisory_lock_invoice_dedup(lock_key BIGINT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_lock(lock_key);
END;
$$;

CREATE OR REPLACE FUNCTION advisory_unlock_invoice_dedup(lock_key BIGINT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_unlock(lock_key);
END;
$$;

COMMIT;
