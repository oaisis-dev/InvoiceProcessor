BEGIN;

-- Migration 0031: System template tables for deterministic invoice canonicalization.
-- These are platform-level reference tables (no RLS). Accessed via service-role key.
-- Tables: canonical_value_types, system_canonical_fields, system_term_mappings,
--         system_categories, system_category_rules, system_normalization_settings,
--         system_term_recommendations, system_category_recommendations, format_options.

-- ============================================================================
-- 1. canonical_value_types — master field type registry
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.canonical_value_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (BTRIM(code) <> ''),
  display_name TEXT NOT NULL CHECK (BTRIM(display_name) <> ''),
  base_kind TEXT NOT NULL CHECK (base_kind IN ('text', 'numeric', 'date', 'boolean', 'json')),
  parse_hint JSONB NOT NULL DEFAULT '{}',
  display_format JSONB NOT NULL DEFAULT '{}',
  validation_rules JSONB NOT NULL DEFAULT '{}',
  input_widget TEXT NOT NULL DEFAULT 'text'
    CHECK (input_widget IN ('text', 'number', 'date_picker', 'toggle', 'dropdown', 'textarea')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_canonical_value_types_set_updated_at ON public.canonical_value_types;
CREATE TRIGGER trg_canonical_value_types_set_updated_at
BEFORE UPDATE ON public.canonical_value_types
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 2. system_canonical_fields — template: what fields exist per section
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.system_canonical_fields (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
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

-- Unique on (section_type, lower(field_key)) for auto-discovery ON CONFLICT
CREATE UNIQUE INDEX IF NOT EXISTS idx_system_canonical_fields_section_key
  ON public.system_canonical_fields (section_type, LOWER(field_key));

DROP TRIGGER IF EXISTS trg_system_canonical_fields_set_updated_at ON public.system_canonical_fields;
CREATE TRIGGER trg_system_canonical_fields_set_updated_at
BEFORE UPDATE ON public.system_canonical_fields
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. system_term_mappings — template: label-to-field aliases
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.system_term_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  canonical_field_id UUID NOT NULL REFERENCES public.system_canonical_fields(id) ON DELETE CASCADE,
  section_type TEXT NOT NULL CHECK (section_type IN ('header', 'line_item', 'summary')),
  vendor_name_pattern TEXT,
  match_mode TEXT NOT NULL DEFAULT 'exact' CHECK (match_mode IN ('exact', 'contains', 'regex', 'normalized_exact')),
  match_value TEXT NOT NULL CHECK (BTRIM(match_value) <> ''),
  priority INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_ignored BOOLEAN NOT NULL DEFAULT FALSE,
  cast_options JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_system_term_mappings_set_updated_at ON public.system_term_mappings;
CREATE TRIGGER trg_system_term_mappings_set_updated_at
BEFORE UPDATE ON public.system_term_mappings
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. system_categories — template: category taxonomy
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.system_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (BTRIM(code) <> ''),
  display_name TEXT NOT NULL CHECK (BTRIM(display_name) <> ''),
  description TEXT,
  default_account INTEGER,
  default_sub_account INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_system_categories_set_updated_at ON public.system_categories;
CREATE TRIGGER trg_system_categories_set_updated_at
BEFORE UPDATE ON public.system_categories
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. system_category_rules — template: category assignment rules
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.system_category_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES public.system_categories(id) ON DELETE CASCADE,
  vendor_name_pattern TEXT,
  match_mode TEXT NOT NULL DEFAULT 'contains' CHECK (match_mode IN ('exact', 'contains', 'regex', 'normalized_exact')),
  match_source TEXT NOT NULL DEFAULT 'description' CHECK (match_source IN ('description', 'item_code', 'section')),
  match_value TEXT NOT NULL CHECK (BTRIM(match_value) <> ''),
  priority INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_system_category_rules_set_updated_at ON public.system_category_rules;
CREATE TRIGGER trg_system_category_rules_set_updated_at
BEFORE UPDATE ON public.system_category_rules
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 6. system_normalization_settings — system-level vendor parsing defaults
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.system_normalization_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_name_pattern TEXT NOT NULL CHECK (BTRIM(vendor_name_pattern) <> ''),
  setting_key TEXT NOT NULL CHECK (BTRIM(setting_key) <> ''),
  value TEXT NOT NULL,
  promoted_by UUID REFERENCES public.platform_admins(id) ON DELETE SET NULL,
  promoted_from_signal TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_system_norm_settings_pattern_key
  ON public.system_normalization_settings (vendor_name_pattern, setting_key);

DROP TRIGGER IF EXISTS trg_system_normalization_settings_set_updated_at ON public.system_normalization_settings;
CREATE TRIGGER trg_system_normalization_settings_set_updated_at
BEFORE UPDATE ON public.system_normalization_settings
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 7. system_term_recommendations — cross-org unresolved labels for platform admin
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.system_term_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  raw_label TEXT NOT NULL CHECK (BTRIM(raw_label) <> ''),
  section_type TEXT NOT NULL CHECK (section_type IN ('header', 'line_item', 'summary')),
  vendor_name_pattern TEXT,
  suggested_field_key TEXT,
  org_count INTEGER NOT NULL DEFAULT 1,
  total_occurrences INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'promoted', 'dismissed')),
  promoted_to_id UUID REFERENCES public.system_term_mappings(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES public.platform_admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_system_term_recommendations_set_updated_at ON public.system_term_recommendations;
CREATE TRIGGER trg_system_term_recommendations_set_updated_at
BEFORE UPDATE ON public.system_term_recommendations
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 8. system_category_recommendations — cross-org unresolved categories
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.system_category_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  raw_description TEXT NOT NULL CHECK (BTRIM(raw_description) <> ''),
  vendor_name_pattern TEXT,
  suggested_category_code TEXT,
  org_count INTEGER NOT NULL DEFAULT 1,
  total_occurrences INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'promoted', 'dismissed')),
  promoted_to_id UUID REFERENCES public.system_category_rules(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES public.platform_admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_system_category_recommendations_set_updated_at ON public.system_category_recommendations;
CREATE TRIGGER trg_system_category_recommendations_set_updated_at
BEFORE UPDATE ON public.system_category_recommendations
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 9. format_options — reference table for available format choices
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.format_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key TEXT NOT NULL CHECK (BTRIM(setting_key) <> ''),
  option_value TEXT NOT NULL,
  display_label TEXT NOT NULL CHECK (BTRIM(display_label) <> ''),
  region_hint TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_format_options_key_value
  ON public.format_options (setting_key, option_value);

-- ============================================================================
-- SEED DATA
-- ============================================================================

-- ---------- canonical_value_types ----------
INSERT INTO public.canonical_value_types (code, display_name, base_kind, parse_hint, input_widget) VALUES
  ('string',          'Text',            'text',    '{}',                                    'text'),
  ('number',          'Number',          'numeric', '{}',                                    'number'),
  ('currency_amount', 'Currency Amount', 'numeric', '{"strip_symbols": true}',               'number'),
  ('date',            'Date',            'date',    '{}',                                    'date_picker'),
  ('boolean',         'Boolean',         'boolean', '{}',                                    'toggle'),
  ('enum',            'Enum',            'text',    '{}',                                    'dropdown'),
  ('json',            'JSON',            'json',    '{}',                                    'textarea')
ON CONFLICT (code) DO NOTHING;

-- ---------- system_canonical_fields ----------
-- Header fields
INSERT INTO public.system_canonical_fields (section_type, field_key, display_name, value_type_id, is_required, sort_order) VALUES
  ('header', 'invoice_number', 'Invoice Number', (SELECT id FROM public.canonical_value_types WHERE code = 'string'),          TRUE,  10),
  ('header', 'invoice_date',   'Invoice Date',   (SELECT id FROM public.canonical_value_types WHERE code = 'date'),            TRUE,  20),
  ('header', 'vendor_name',    'Vendor Name',    (SELECT id FROM public.canonical_value_types WHERE code = 'string'),          TRUE,  30),
  ('header', 'vendor_address', 'Vendor Address', (SELECT id FROM public.canonical_value_types WHERE code = 'string'),          FALSE, 40),
  ('header', 'customer_name',  'Customer Name',  (SELECT id FROM public.canonical_value_types WHERE code = 'string'),          FALSE, 50),
  ('header', 'customer_address','Customer Address',(SELECT id FROM public.canonical_value_types WHERE code = 'string'),         FALSE, 60),
  ('header', 'currency',       'Currency',       (SELECT id FROM public.canonical_value_types WHERE code = 'string'),          FALSE, 70)
ON CONFLICT (section_type, LOWER(field_key)) DO NOTHING;

-- Line item fields
INSERT INTO public.system_canonical_fields (section_type, field_key, display_name, value_type_id, is_required, sort_order) VALUES
  ('line_item', 'quantity',       'Quantity',       (SELECT id FROM public.canonical_value_types WHERE code = 'number'),          FALSE, 10),
  ('line_item', 'size',           'Size',           (SELECT id FROM public.canonical_value_types WHERE code = 'string'),          FALSE, 15),
  ('line_item', 'unit',           'Unit',           (SELECT id FROM public.canonical_value_types WHERE code = 'string'),          FALSE, 20),
  ('line_item', 'description',    'Description',    (SELECT id FROM public.canonical_value_types WHERE code = 'string'),          TRUE,  30),
  ('line_item', 'item_code',      'Item Code',      (SELECT id FROM public.canonical_value_types WHERE code = 'string'),          FALSE, 40),
  ('line_item', 'unit_price',     'Unit Price',     (SELECT id FROM public.canonical_value_types WHERE code = 'currency_amount'), FALSE, 50),
  ('line_item', 'extended_price', 'Extended Price', (SELECT id FROM public.canonical_value_types WHERE code = 'currency_amount'), FALSE, 60),
  ('line_item', 'tax_amount',     'Tax Amount',     (SELECT id FROM public.canonical_value_types WHERE code = 'currency_amount'), FALSE, 70),
  ('line_item', 'amount',         'Amount',         (SELECT id FROM public.canonical_value_types WHERE code = 'currency_amount'), FALSE, 80)
ON CONFLICT (section_type, LOWER(field_key)) DO NOTHING;

-- Summary fields
INSERT INTO public.system_canonical_fields (section_type, field_key, display_name, value_type_id, is_required, sort_order) VALUES
  ('summary', 'total_amount',    'Total Amount',    (SELECT id FROM public.canonical_value_types WHERE code = 'currency_amount'), TRUE,  10),
  ('summary', 'subtotal_amount', 'Subtotal',        (SELECT id FROM public.canonical_value_types WHERE code = 'currency_amount'), FALSE, 20),
  ('summary', 'tax_amount',      'Tax Amount',      (SELECT id FROM public.canonical_value_types WHERE code = 'currency_amount'), FALSE, 30),
  ('summary', 'freight_amount',  'Freight',         (SELECT id FROM public.canonical_value_types WHERE code = 'currency_amount'), FALSE, 40),
  ('summary', 'shipping_amount', 'Shipping',        (SELECT id FROM public.canonical_value_types WHERE code = 'currency_amount'), FALSE, 50),
  ('summary', 'discount_amount', 'Discount',        (SELECT id FROM public.canonical_value_types WHERE code = 'currency_amount'), FALSE, 60)
ON CONFLICT (section_type, LOWER(field_key)) DO NOTHING;

-- ---------- system_term_mappings (from _FIELD_ALIASES in extract.py) ----------
INSERT INTO public.system_term_mappings (canonical_field_id, section_type, match_mode, match_value, priority) VALUES
  ((SELECT id FROM public.system_canonical_fields WHERE section_type = 'line_item' AND LOWER(field_key) = 'quantity'),    'line_item', 'normalized_exact', 'qty',                 0),
  ((SELECT id FROM public.system_canonical_fields WHERE section_type = 'line_item' AND LOWER(field_key) = 'item_code'),   'line_item', 'normalized_exact', 'code',                0),
  ((SELECT id FROM public.system_canonical_fields WHERE section_type = 'line_item' AND LOWER(field_key) = 'item_code'),   'line_item', 'normalized_exact', 'product_code',        0),
  ((SELECT id FROM public.system_canonical_fields WHERE section_type = 'line_item' AND LOWER(field_key) = 'unit_price'),  'line_item', 'normalized_exact', 'price',               0),
  ((SELECT id FROM public.system_canonical_fields WHERE section_type = 'line_item' AND LOWER(field_key) = 'description'), 'line_item', 'normalized_exact', 'product_name',        0),
  ((SELECT id FROM public.system_canonical_fields WHERE section_type = 'line_item' AND LOWER(field_key) = 'description'), 'line_item', 'normalized_exact', 'item_name',           0),
  ((SELECT id FROM public.system_canonical_fields WHERE section_type = 'line_item' AND LOWER(field_key) = 'description'), 'line_item', 'normalized_exact', 'item_description',    0),
  ((SELECT id FROM public.system_canonical_fields WHERE section_type = 'line_item' AND LOWER(field_key) = 'description'), 'line_item', 'normalized_exact', 'product_description', 0)
ON CONFLICT DO NOTHING;

-- ---------- system_categories (from CLASSIFICATION_PROMPT in gemini_llm.py) ----------
INSERT INTO public.system_categories (code, display_name, sort_order) VALUES
  ('COS-SEAFOOD',                       'COS - Seafood',                         10),
  ('COS-KITCHEN ALCOHOL',               'COS - Kitchen Alcohol',                 20),
  ('COS-N/A BEVERAGES',                 'COS - N/A Beverages',                   30),
  ('COS-LIQUOR',                        'COS - Liquor',                          40),
  ('COS-BEER',                          'COS - Beer',                            50),
  ('COS-WINE',                          'COS - Wine',                            60),
  ('COS-BAR CONSUMABLES',               'COS - Bar Consumables',                 70),
  ('COS-MEAT',                          'COS - Meat',                            80),
  ('COS-POULTRY',                       'COS - Poultry',                         90),
  ('COS-PRODUCE',                       'COS - Produce',                        100),
  ('COS-DAIRY',                         'COS - Dairy',                          110),
  ('COS-REBATES-FO0D',                  'COS - Rebates Food',                   120),
  ('COS-OTHER',                         'COS - Other',                          130),
  ('COS-MERCHANDISE',                   'COS - Merchandise',                    140),
  ('CARTAGE FEES',                      'Cartage Fees',                         150),
  ('UNIFORMS',                          'Uniforms',                             160),
  ('LINEN',                             'Linen',                                170),
  ('RESTAURANT SUPPLIES',               'Restaurant Supplies',                  180),
  ('RESTAURANT SUPPLIES - PAPER PLASTIC','Restaurant Supplies - Paper Plastic', 190),
  ('RESTAURANT SUPPLIES - SMALLWARES',  'Restaurant Supplies - Smallwares',     200),
  ('RESTAURANT SUPPLIES - CHEMICALS',   'Restaurant Supplies - Chemicals',      210),
  ('TO GO SUPPLIES',                    'To Go Supplies',                       220),
  ('R&M <$1,000',                       'R&M Under $1,000',                     230),
  ('RECURRING MAINTENANCE',             'Recurring Maintenance',                240),
  ('REAL ESTATE & CONSTRUCTION',        'Real Estate & Construction',           250),
  ('MUSIC & ENTERTAINMENT',             'Music & Entertainment',                260),
  ('BAR EXPENSES',                      'Bar Expenses',                         270),
  ('MISC EXPENSES',                     'Misc Expenses',                        280),
  ('WATER & SEWER',                     'Water & Sewer',                        290),
  ('ELECTRIC',                          'Electric',                             300),
  ('GAS',                               'Gas',                                  310),
  ('SECURITY SERVICES',                 'Security Services',                    320),
  ('WASTE/RENDERING SERVICES',          'Waste/Rendering Services',             330),
  ('TELEPHONE',                         'Telephone',                            340),
  ('PEST CONTROL',                      'Pest Control',                         350),
  ('OFFICE SUPPLIES',                   'Office Supplies',                      360),
  ('DUES & SUBSCRIPTIONS',              'Dues & Subscriptions',                 370),
  ('TRAVEL-TRANSPORTATION',             'Travel - Transportation',              380),
  ('TRAVEL-RENTAL CAR',                 'Travel - Rental Car',                  390),
  ('TRAVEL-LODGING',                    'Travel - Lodging',                     400),
  ('TRAVEL-MEALS/EMPLOYEE',             'Travel - Meals/Employee',              410),
  ('TRAVEL/OTHER',                      'Travel - Other',                       420),
  ('TEAM MEETINGS',                     'Team Meetings',                        430),
  ('FOOD & ENTERTAINMENT',              'Food & Entertainment',                 440),
  ('POSTAGE/FREIGHT/COURIER',           'Postage/Freight/Courier',              450),
  ('MISC G&A',                          'Misc G&A',                             460),
  ('CONSULTING SERVICES',               'Consulting Services',                  470),
  ('LEGAL FEES',                        'Legal Fees',                           480),
  ('ACCOUNTING FEES',                   'Accounting Fees',                      490),
  ('OTHER PROFESSIONAL FEES',           'Other Professional Fees',              500),
  ('LIQUOR TAXES & LICENSES',           'Liquor Taxes & Licenses',              510),
  ('RESEARCH & DEVELOPMENT',            'Research & Development',               520),
  ('RESEARCH AND DEVELOPMENT-FOO',      'Research and Development - FOO',       530),
  ('BUILDING MAINTENANCE AND REPAI',    'Building Maintenance and Repair',      540),
  ('EQUIPMENT RENTAL',                  'Equipment Rental',                     550),
  ('BASE RENT',                         'Base Rent',                            560),
  ('842 LEASE EXPENSE',                 '842 Lease Expense',                    570),
  ('R/E CONTIGENT RENT',                'R/E Contingent Rent',                  580),
  ('R/E DEFERRED RENT',                 'R/E Deferred Rent',                    590),
  ('R/E CAM',                           'R/E CAM',                              600),
  ('R/E TAXES',                         'R/E Taxes',                            610),
  ('FRANCHISE ROYALTY',                  'Franchise Royalty',                    620),
  ('BUILDING/PROPERTY INSURANCE',       'Building/Property Insurance',          630),
  ('LIABILITY INSURANCE',               'Liability Insurance',                  640),
  ('WC INSURANCE',                      'WC Insurance',                         650),
  ('OTHER INSURANCE',                   'Other Insurance',                      660),
  ('INTEREST INCOME',                   'Interest Income',                      670),
  ('INTEREST EXPENSE',                  'Interest Expense',                     680),
  ('LATE FEES',                         'Late Fees',                            690)
ON CONFLICT (code) DO NOTHING;

-- ---------- format_options (date formats, decimal separators, currencies) ----------
INSERT INTO public.format_options (setting_key, option_value, display_label, region_hint, sort_order) VALUES
  -- Date input formats
  ('date_input_format', 'auto',        'Auto-detect',     NULL, 0),
  ('date_input_format', 'MM/DD/YYYY',  'MM/DD/YYYY',      'US', 10),
  ('date_input_format', 'DD/MM/YYYY',  'DD/MM/YYYY',      'EU', 20),
  ('date_input_format', 'DD.MM.YYYY',  'DD.MM.YYYY',      'DE', 30),
  ('date_input_format', 'YYYY-MM-DD',  'YYYY-MM-DD (ISO)','INT', 40),
  ('date_input_format', 'YYYY/MM/DD',  'YYYY/MM/DD',      'JP', 50),
  ('date_input_format', 'DD-MM-YYYY',  'DD-MM-YYYY',      'EU', 60),
  ('date_input_format', 'MM-DD-YYYY',  'MM-DD-YYYY',      'US', 70),
  -- Date display formats
  ('date_display_format', 'YYYY-MM-DD',  'YYYY-MM-DD (ISO)', NULL, 0),
  ('date_display_format', 'MM/DD/YYYY',  'MM/DD/YYYY',       'US', 10),
  ('date_display_format', 'DD/MM/YYYY',  'DD/MM/YYYY',       'EU', 20),
  ('date_display_format', 'DD.MM.YYYY',  'DD.MM.YYYY',       'DE', 30),
  -- Decimal separators
  ('decimal_separator', 'auto', 'Auto-detect',  NULL, 0),
  ('decimal_separator', '.',    'Period (.)',    'US', 10),
  ('decimal_separator', ',',    'Comma (,)',     'EU', 20),
  -- Thousands separators
  ('thousands_separator', 'auto', 'Auto-detect',  NULL, 0),
  ('thousands_separator', ',',    'Comma (,)',     'US', 10),
  ('thousands_separator', '.',    'Period (.)',     'EU', 20),
  ('thousands_separator', ' ',    'Space',          'FR', 30),
  ('thousands_separator', '''',   'Apostrophe',     'CH', 40),
  -- Currency codes (most common)
  ('currency_code', 'USD', 'US Dollar (USD)',       'US', 10),
  ('currency_code', 'EUR', 'Euro (EUR)',             'EU', 20),
  ('currency_code', 'GBP', 'British Pound (GBP)',   'GB', 30),
  ('currency_code', 'CAD', 'Canadian Dollar (CAD)', 'CA', 40),
  ('currency_code', 'AUD', 'Australian Dollar (AUD)','AU', 50),
  ('currency_code', 'JPY', 'Japanese Yen (JPY)',    'JP', 60),
  ('currency_code', 'CHF', 'Swiss Franc (CHF)',     'CH', 70),
  ('currency_code', 'MXN', 'Mexican Peso (MXN)',    'MX', 80)
ON CONFLICT (setting_key, option_value) DO NOTHING;

COMMIT;
