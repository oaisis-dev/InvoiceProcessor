BEGIN;

-- Restore original processing_stage CHECK constraints
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_processing_stage_check;
ALTER TABLE public.invoices ADD CONSTRAINT invoices_processing_stage_check
  CHECK (processing_stage IS NULL OR processing_stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'verification', 'duplicate_check',
    'validation', 'repair_pricing', 'classification'
  ));

ALTER TABLE public.processing_jobs DROP CONSTRAINT IF EXISTS processing_jobs_stage_check;
ALTER TABLE public.processing_jobs ADD CONSTRAINT processing_jobs_stage_check
  CHECK (stage IS NULL OR stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'verification', 'duplicate_check',
    'validation', 'repair_pricing', 'classification', 'export'
  ));

-- Remove line item columns
ALTER TABLE public.invoice_line_items DROP CONSTRAINT IF EXISTS line_items_normalization_status_check;
ALTER TABLE public.invoice_line_items
  DROP COLUMN IF EXISTS matched_mapping_ids,
  DROP COLUMN IF EXISTS excluded_labels,
  DROP COLUMN IF EXISTS unresolved_labels,
  DROP COLUMN IF EXISTS normalization_status,
  DROP COLUMN IF EXISTS normalized_payload,
  DROP COLUMN IF EXISTS raw_payload;

-- Remove invoice columns
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_normalization_status_check;
ALTER TABLE public.invoices
  DROP COLUMN IF EXISTS currency,
  DROP COLUMN IF EXISTS discount_amount,
  DROP COLUMN IF EXISTS shipping_amount,
  DROP COLUMN IF EXISTS freight_amount,
  DROP COLUMN IF EXISTS tax_amount_total,
  DROP COLUMN IF EXISTS subtotal_amount,
  DROP COLUMN IF EXISTS needs_reexport,
  DROP COLUMN IF EXISTS last_full_reprocess_at,
  DROP COLUMN IF EXISTS normalized_with_config_version,
  DROP COLUMN IF EXISTS processed_with_pipeline_version,
  DROP COLUMN IF EXISTS normalization_status,
  DROP COLUMN IF EXISTS normalized_document,
  DROP COLUMN IF EXISTS raw_extraction;

COMMIT;
