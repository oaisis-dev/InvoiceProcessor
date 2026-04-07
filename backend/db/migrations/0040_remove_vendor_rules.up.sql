-- Migration 0040: Remove vendor_rules table
--
-- GL account mapping has moved to org_categories.default_account/default_sub_account.
-- org_normalization_settings.vendor_rule_id FK is replaced with vendor_name_pattern TEXT.

-- 1. Add vendor_name_pattern column to org_normalization_settings
ALTER TABLE org_normalization_settings
  ADD COLUMN IF NOT EXISTS vendor_name_pattern TEXT;

-- 2. Backfill: copy vendor_name from vendor_rules where FK exists
UPDATE org_normalization_settings ons
SET vendor_name_pattern = vr.vendor_name
FROM vendor_rules vr
WHERE ons.vendor_rule_id = vr.id;

-- 3. Drop the old unique index (uses vendor_rule_id)
DROP INDEX IF EXISTS idx_org_normalization_settings_scope_key;

-- 4. Drop the vendor_rule_id FK column
ALTER TABLE org_normalization_settings DROP COLUMN IF EXISTS vendor_rule_id;

-- 5. Create new unique index using vendor_name_pattern
CREATE UNIQUE INDEX idx_org_normalization_settings_scope_key
  ON org_normalization_settings (
    org_id,
    COALESCE(vendor_name_pattern, ''),
    setting_key
  );

-- 6. Drop vendor_rules table (CASCADE drops FKs, RLS policies, triggers, indexes)
DROP TABLE IF EXISTS vendor_rules CASCADE;
