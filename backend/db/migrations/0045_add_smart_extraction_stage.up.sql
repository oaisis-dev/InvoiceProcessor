-- Add smart_extraction to processing stage constraints
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_processing_stage_check;
ALTER TABLE public.invoices ADD CONSTRAINT invoices_processing_stage_check
  CHECK (processing_stage IS NULL OR processing_stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'smart_extraction', 'verification',
    'duplicate_check', 'validation', 'repair_pricing', 'classification', 'normalization'
  ));

ALTER TABLE public.processing_jobs DROP CONSTRAINT IF EXISTS processing_jobs_stage_check;
ALTER TABLE public.processing_jobs ADD CONSTRAINT processing_jobs_stage_check
  CHECK (stage IS NULL OR stage IN (
    'rotate_pdf', 'ocr', 'extraction', 'smart_extraction', 'verification',
    'duplicate_check', 'validation', 'repair_pricing', 'classification', 'normalization', 'export'
  ));
