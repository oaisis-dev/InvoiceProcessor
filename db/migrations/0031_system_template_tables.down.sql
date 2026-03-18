BEGIN;

-- Reverse of 0031: drop system template tables in dependency order.
DROP TABLE IF EXISTS public.format_options CASCADE;
DROP TABLE IF EXISTS public.system_category_recommendations CASCADE;
DROP TABLE IF EXISTS public.system_term_recommendations CASCADE;
DROP TABLE IF EXISTS public.system_normalization_settings CASCADE;
DROP TABLE IF EXISTS public.system_category_rules CASCADE;
DROP TABLE IF EXISTS public.system_categories CASCADE;
DROP TABLE IF EXISTS public.system_term_mappings CASCADE;
DROP TABLE IF EXISTS public.system_canonical_fields CASCADE;
DROP TABLE IF EXISTS public.canonical_value_types CASCADE;

COMMIT;
