BEGIN;

-- Migration 0032: Org runtime tables for deterministic canonicalization.
-- All tables have RLS on org_id. These start EMPTY — runtime fallback to system tables.

-- ============================================================================
-- 1. org_canonical_fields — org's active field schema
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.org_canonical_fields (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  source_system_field_id UUID REFERENCES public.system_canonical_fields(id) ON DELETE SET NULL,
  section_type TEXT NOT NULL CHECK (section_type IN ('header', 'line_item', 'summary')),
  field_key TEXT NOT NULL CHECK (BTRIM(field_key) <> ''),
  display_name TEXT NOT NULL CHECK (BTRIM(display_name) <> ''),
  value_type_id UUID NOT NULL REFERENCES public.canonical_value_types(id) ON DELETE RESTRICT,
  type_metadata JSONB NOT NULL DEFAULT '{}',
  is_required BOOLEAN NOT NULL DEFAULT FALSE,
  show_in_review BOOLEAN NOT NULL DEFAULT TRUE,
  show_in_export BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_org_canonical_fields_org_section_key
  ON public.org_canonical_fields (org_id, section_type, LOWER(field_key));

DROP TRIGGER IF EXISTS trg_org_canonical_fields_set_updated_at ON public.org_canonical_fields;
CREATE TRIGGER trg_org_canonical_fields_set_updated_at
BEFORE UPDATE ON public.org_canonical_fields
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RLS
ALTER TABLE public.org_canonical_fields ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view org canonical fields in their org"
  ON public.org_canonical_fields FOR SELECT
  USING (org_id = current_user_org_id());

CREATE POLICY "Users can insert org canonical fields in their org"
  ON public.org_canonical_fields FOR INSERT
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can update org canonical fields in their org"
  ON public.org_canonical_fields FOR UPDATE
  USING (org_id = current_user_org_id())
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can delete org canonical fields in their org"
  ON public.org_canonical_fields FOR DELETE
  USING (org_id = current_user_org_id());

-- ============================================================================
-- 2. org_term_mappings — org's label-to-field mappings (+ cast_options for Tier 4)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.org_term_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  source_system_mapping_id UUID REFERENCES public.system_term_mappings(id) ON DELETE SET NULL,
  canonical_field_id UUID NOT NULL REFERENCES public.org_canonical_fields(id) ON DELETE CASCADE,
  section_type TEXT NOT NULL CHECK (section_type IN ('header', 'line_item', 'summary')),
  vendor_name_pattern TEXT,
  match_mode TEXT NOT NULL DEFAULT 'exact' CHECK (match_mode IN ('exact', 'contains', 'regex', 'normalized_exact')),
  match_value TEXT NOT NULL CHECK (BTRIM(match_value) <> ''),
  priority INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_ignored BOOLEAN NOT NULL DEFAULT FALSE,
  cast_options JSONB NOT NULL DEFAULT '{}',
  source TEXT NOT NULL DEFAULT 'admin' CHECK (source IN ('admin', 'org_admin_approved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_org_term_mappings_set_updated_at ON public.org_term_mappings;
CREATE TRIGGER trg_org_term_mappings_set_updated_at
BEFORE UPDATE ON public.org_term_mappings
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RLS
ALTER TABLE public.org_term_mappings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view org term mappings in their org"
  ON public.org_term_mappings FOR SELECT
  USING (org_id = current_user_org_id());

CREATE POLICY "Users can insert org term mappings in their org"
  ON public.org_term_mappings FOR INSERT
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can update org term mappings in their org"
  ON public.org_term_mappings FOR UPDATE
  USING (org_id = current_user_org_id())
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can delete org term mappings in their org"
  ON public.org_term_mappings FOR DELETE
  USING (org_id = current_user_org_id());

-- ============================================================================
-- 3. org_categories — org's category taxonomy
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.org_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  source_system_category_id UUID REFERENCES public.system_categories(id) ON DELETE SET NULL,
  code TEXT NOT NULL CHECK (BTRIM(code) <> ''),
  display_name TEXT NOT NULL CHECK (BTRIM(display_name) <> ''),
  description TEXT,
  default_account INTEGER,
  default_sub_account INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_org_categories_org_code
  ON public.org_categories (org_id, LOWER(code));

DROP TRIGGER IF EXISTS trg_org_categories_set_updated_at ON public.org_categories;
CREATE TRIGGER trg_org_categories_set_updated_at
BEFORE UPDATE ON public.org_categories
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RLS
ALTER TABLE public.org_categories ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view org categories in their org"
  ON public.org_categories FOR SELECT
  USING (org_id = current_user_org_id());

CREATE POLICY "Users can insert org categories in their org"
  ON public.org_categories FOR INSERT
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can update org categories in their org"
  ON public.org_categories FOR UPDATE
  USING (org_id = current_user_org_id())
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can delete org categories in their org"
  ON public.org_categories FOR DELETE
  USING (org_id = current_user_org_id());

-- ============================================================================
-- 4. org_category_rules — org's category assignment rules
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.org_category_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  source_system_rule_id UUID REFERENCES public.system_category_rules(id) ON DELETE SET NULL,
  category_id UUID NOT NULL REFERENCES public.org_categories(id) ON DELETE CASCADE,
  vendor_name_pattern TEXT,
  match_mode TEXT NOT NULL DEFAULT 'contains' CHECK (match_mode IN ('exact', 'contains', 'regex', 'normalized_exact')),
  match_source TEXT NOT NULL DEFAULT 'description' CHECK (match_source IN ('description', 'item_code', 'section')),
  match_value TEXT NOT NULL CHECK (BTRIM(match_value) <> ''),
  priority INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  source TEXT NOT NULL DEFAULT 'admin' CHECK (source IN ('admin', 'org_admin_approved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_org_category_rules_set_updated_at ON public.org_category_rules;
CREATE TRIGGER trg_org_category_rules_set_updated_at
BEFORE UPDATE ON public.org_category_rules
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RLS
ALTER TABLE public.org_category_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view org category rules in their org"
  ON public.org_category_rules FOR SELECT
  USING (org_id = current_user_org_id());

CREATE POLICY "Users can insert org category rules in their org"
  ON public.org_category_rules FOR INSERT
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can update org category rules in their org"
  ON public.org_category_rules FOR UPDATE
  USING (org_id = current_user_org_id())
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can delete org category rules in their org"
  ON public.org_category_rules FOR DELETE
  USING (org_id = current_user_org_id());

-- ============================================================================
-- 5. org_normalization_settings — Tiers 2+3 combined
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.org_normalization_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  vendor_rule_id UUID REFERENCES public.vendor_rules(id) ON DELETE CASCADE,
  -- NULL = org default (Tier 2), non-NULL = vendor override (Tier 3)
  setting_key TEXT NOT NULL CHECK (BTRIM(setting_key) <> ''),
  value TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Unique on (org_id, COALESCE(vendor_rule_id, sentinel), setting_key)
CREATE UNIQUE INDEX IF NOT EXISTS idx_org_normalization_settings_scope_key
  ON public.org_normalization_settings (
    org_id,
    COALESCE(vendor_rule_id, '00000000-0000-0000-0000-000000000000'::uuid),
    setting_key
  );

DROP TRIGGER IF EXISTS trg_org_normalization_settings_set_updated_at ON public.org_normalization_settings;
CREATE TRIGGER trg_org_normalization_settings_set_updated_at
BEFORE UPDATE ON public.org_normalization_settings
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RLS
ALTER TABLE public.org_normalization_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view org normalization settings in their org"
  ON public.org_normalization_settings FOR SELECT
  USING (org_id = current_user_org_id());

CREATE POLICY "Users can insert org normalization settings in their org"
  ON public.org_normalization_settings FOR INSERT
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can update org normalization settings in their org"
  ON public.org_normalization_settings FOR UPDATE
  USING (org_id = current_user_org_id())
  WITH CHECK (org_id = current_user_org_id());

CREATE POLICY "Users can delete org normalization settings in their org"
  ON public.org_normalization_settings FOR DELETE
  USING (org_id = current_user_org_id());

-- ============================================================================
-- 6. Add normalization_config_version to organizations
-- ============================================================================
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS normalization_config_version BIGINT NOT NULL DEFAULT 0;

-- ============================================================================
-- 7. Atomic increment function for normalization_config_version
-- ============================================================================
CREATE OR REPLACE FUNCTION public.increment_normalization_config_version(p_org_id UUID)
RETURNS BIGINT
LANGUAGE sql
AS $$
  UPDATE public.organizations
  SET normalization_config_version = normalization_config_version + 1
  WHERE id = p_org_id
  RETURNING normalization_config_version;
$$;

COMMIT;
