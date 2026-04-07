BEGIN;

-- Platform admins — separate from tenant "users" table.
-- Accessed exclusively via service-role key (no RLS).
CREATE TABLE IF NOT EXISTS public.platform_admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_user_id TEXT NOT NULL UNIQUE CHECK (BTRIM(clerk_user_id) <> ''),
  email TEXT NOT NULL CHECK (BTRIM(email) <> ''),
  display_name TEXT,
  permissions TEXT[] NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_platform_admins_email
  ON public.platform_admins (LOWER(BTRIM(email)));

DROP TRIGGER IF EXISTS trg_platform_admins_set_updated_at ON public.platform_admins;
CREATE TRIGGER trg_platform_admins_set_updated_at
BEFORE UPDATE ON public.platform_admins
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- Platform settings — key/value config store for platform-wide configuration.
-- Accessed exclusively via service-role key (no RLS).
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key TEXT PRIMARY KEY CHECK (BTRIM(key) <> ''),
  value JSONB NOT NULL DEFAULT '{}',
  description TEXT,
  updated_by UUID REFERENCES public.platform_admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_platform_settings_set_updated_at ON public.platform_settings;
CREATE TRIGGER trg_platform_settings_set_updated_at
BEFORE UPDATE ON public.platform_settings
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- Seed default settings
INSERT INTO public.platform_settings (key, value, description) VALUES
  ('feature_flags', '{}'::jsonb, 'Global feature flags'),
  ('maintenance_mode', 'false'::jsonb, 'Whether the platform is in maintenance mode')
ON CONFLICT (key) DO NOTHING;

COMMIT;
