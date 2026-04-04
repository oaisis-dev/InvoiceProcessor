-- 0047 rollback
DROP INDEX IF EXISTS public.idx_format_options_one_default;
ALTER TABLE public.format_options DROP COLUMN IF EXISTS is_default;
ALTER TABLE public.invoices DROP COLUMN IF EXISTS detected_settings;
