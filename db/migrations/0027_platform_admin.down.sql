BEGIN;

DROP TRIGGER IF EXISTS trg_platform_settings_set_updated_at ON public.platform_settings;
DROP TRIGGER IF EXISTS trg_platform_admins_set_updated_at ON public.platform_admins;
DROP TABLE IF EXISTS public.platform_settings;
DROP TABLE IF EXISTS public.platform_admins;

COMMIT;
