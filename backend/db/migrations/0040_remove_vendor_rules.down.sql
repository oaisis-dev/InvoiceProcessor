-- Migration 0040 DOWN: Restore vendor_rules table and org_normalization_settings FK

-- 1. Recreate vendor_rules table
CREATE TABLE IF NOT EXISTS vendor_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    vendor_name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    field_mappings JSONB NOT NULL DEFAULT '{}'::jsonb,
    category_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
    approved_emails TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_vendor_rules_org_vendor_name_unique
  ON vendor_rules (org_id, LOWER(vendor_name));

CREATE TRIGGER trg_vendor_rules_set_updated_at
BEFORE UPDATE ON vendor_rules
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

ALTER TABLE vendor_rules ENABLE ROW LEVEL SECURITY;

-- 2. Add vendor_rule_id FK back to org_normalization_settings
ALTER TABLE org_normalization_settings
  ADD COLUMN vendor_rule_id UUID REFERENCES vendor_rules(id) ON DELETE CASCADE;

-- 3. Drop the vendor_name_pattern-based unique index
DROP INDEX IF EXISTS idx_org_normalization_settings_scope_key;

-- 4. Drop vendor_name_pattern column
ALTER TABLE org_normalization_settings DROP COLUMN IF EXISTS vendor_name_pattern;

-- 5. Recreate original unique index
CREATE UNIQUE INDEX idx_org_normalization_settings_scope_key
  ON org_normalization_settings (
    org_id,
    COALESCE(vendor_rule_id, '00000000-0000-0000-0000-000000000000'::uuid),
    setting_key
  );
