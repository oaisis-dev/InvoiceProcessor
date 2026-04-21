-- 0048: Add currency symbol to format_options
-- ============================================================================

ALTER TABLE public.format_options
ADD COLUMN IF NOT EXISTS symbol VARCHAR(5);

COMMENT ON COLUMN public.format_options.symbol IS
  'Currency symbol for display and PDF recognition (only applicable to currency_code rows)';

-- Populate symbols for existing currency rows
UPDATE public.format_options SET symbol = '$'   WHERE setting_key = 'currency_code' AND option_value = 'USD';
UPDATE public.format_options SET symbol = '€'   WHERE setting_key = 'currency_code' AND option_value = 'EUR';
UPDATE public.format_options SET symbol = '£'   WHERE setting_key = 'currency_code' AND option_value = 'GBP';
UPDATE public.format_options SET symbol = 'C$'  WHERE setting_key = 'currency_code' AND option_value = 'CAD';
UPDATE public.format_options SET symbol = 'A$'  WHERE setting_key = 'currency_code' AND option_value = 'AUD';
UPDATE public.format_options SET symbol = '¥'   WHERE setting_key = 'currency_code' AND option_value = 'JPY';
UPDATE public.format_options SET symbol = 'CHF'  WHERE setting_key = 'currency_code' AND option_value = 'CHF';
UPDATE public.format_options SET symbol = 'MX$' WHERE setting_key = 'currency_code' AND option_value = 'MXN';
