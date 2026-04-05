-- 0047: Add detected_settings to invoices + is_default flag on format_options
-- ============================================================================

-- 1. Per-invoice LLM-detected normalization settings
ALTER TABLE public.invoices
ADD COLUMN IF NOT EXISTS detected_settings JSONB NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.invoices.detected_settings IS
  'LLM-inferred normalization settings per invoice (currency_code, date_input_format, decimal_separator, thousands_separator)';

-- 2. Add is_default column to format_options so it serves as both
--    the dropdown options AND the system default registry.
ALTER TABLE public.format_options
ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;

-- Only one default per setting_key
CREATE UNIQUE INDEX IF NOT EXISTS idx_format_options_one_default
  ON public.format_options (setting_key) WHERE is_default = TRUE;

-- Mark the baseline defaults
UPDATE public.format_options SET is_default = TRUE
WHERE (setting_key = 'currency_code'       AND option_value = 'USD')
   OR (setting_key = 'date_input_format'   AND option_value = 'auto')
   OR (setting_key = 'date_display_format' AND option_value = 'YYYY-MM-DD')
   OR (setting_key = 'decimal_separator'   AND option_value = 'auto')
   OR (setting_key = 'thousands_separator' AND option_value = 'auto');
