BEGIN;

ALTER TABLE public.organizations DROP COLUMN IF EXISTS normalization_config_version;

DROP TABLE IF EXISTS public.org_normalization_settings CASCADE;
DROP TABLE IF EXISTS public.org_category_rules CASCADE;
DROP TABLE IF EXISTS public.org_categories CASCADE;
DROP TABLE IF EXISTS public.org_term_mappings CASCADE;
DROP TABLE IF EXISTS public.org_canonical_fields CASCADE;

COMMIT;
