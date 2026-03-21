BEGIN;

-- Migration 0033: Add normalization columns to invoices and invoice_line_items.
-- Also update processing_stage CHECK to include 'normalization'.

-- ============================================================================
-- 1. invoices — new columns for raw extraction and normalization
-- ============================================================================
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS raw_extraction JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS normalized_document JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS normalization_status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS processed_with_pipeline_version TEXT,
  ADD COLUMN IF NOT EXISTS normalized_with_config_version BIGINT,
  ADD COLUMN IF NOT EXISTS last_full_reprocess_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS needs_reexport BOOLEAN NOT NULL DEFAULT FALSE,
  -- Promoted financial fields from normalized_document
  ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS tax_amount_total NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS freight_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS shipping_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS currency TEXT;

-- CHECK constraint for normalization_status
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_normalization_status_check;
ALTER TABLE public.invoices ADD CONSTRAINT invoices_normalization_status_check
  CHECK (normalization_status IN ('pending', 'completed', 'failed', 'skipped'));

-- ============================================================================
-- 2. invoice_line_items — raw payload and normalization tracking
-- ============================================================================
ALTER TABLE public.invoice_line_items
  ADD COLUMN IF NOT EXISTS raw_payload JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS normalized_payload JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS normalization_status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS unresolved_labels JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS excluded_labels JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS matched_mapping_ids UUID[] NOT NULL DEFAULT '{}';

ALTER TABLE public.invoice_line_items DROP CONSTRAINT IF EXISTS line_items_normalization_status_check;
ALTER TABLE public.invoice_line_items ADD CONSTRAINT line_items_normalization_status_check
  CHECK (normalization_status IN ('pending', 'completed', 'failed', 'skipped'));

-- ============================================================================
-- 3. Update processing_stage CHECK to include 'normalization'
-- ============================================================================
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_processing_stage_check;
ALTER TABLE public.invoices ADD CONSTRAINT invoices_processing_stage_check
  CHECK (processing_stage IS NULL OR processing_stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'verification', 'duplicate_check',
    'validation', 'repair_pricing', 'classification', 'normalization'
  ));

ALTER TABLE public.processing_jobs DROP CONSTRAINT IF EXISTS processing_jobs_stage_check;
ALTER TABLE public.processing_jobs ADD CONSTRAINT processing_jobs_stage_check
  CHECK (stage IS NULL OR stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'verification', 'duplicate_check',
    'validation', 'repair_pricing', 'classification', 'normalization', 'export'
  ));

COMMIT;
