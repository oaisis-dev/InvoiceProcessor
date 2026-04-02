/**
 * Input/output types for the normalization engine.
 */

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface NormalizationDefaults {
  readonly currency_code: "USD";
  readonly date_input_format: "auto";
  readonly date_display_format: "YYYY-MM-DD";
  readonly decimal_separator: "auto";
  readonly thousands_separator: "auto";
}

export const NORMALIZATION_DEFAULTS: NormalizationDefaults = {
  currency_code: "USD",
  date_input_format: "auto",
  date_display_format: "YYYY-MM-DD",
  decimal_separator: "auto",
  thousands_separator: "auto",
} as const;

export interface EffectiveSettings {
  currency_code: string;
  date_input_format: string;
  date_display_format: string;
  decimal_separator: string;
  thousands_separator: string;
}

// ---------------------------------------------------------------------------
// Config containers (passed into the engine)
// ---------------------------------------------------------------------------

export interface OrgConfig {
  fields: unknown[];
  mappings: unknown[];
  categories: unknown[];
  category_rules: unknown[];
  org_settings: Record<string, string>;
  vendor_settings: Record<string, string>;
}

export interface SystemConfig {
  fields: unknown[];
  mappings: unknown[];
  categories: unknown[];
  category_rules: unknown[];
  system_settings: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export interface MappingResult {
  status: "matched" | "unresolved" | "excluded";
  canonical_field_id?: string | null;
  canonical_field_key?: string | null;
  cast_options: Record<string, unknown>;
  mapping_id?: string | null;
  source: string;
}

export interface CastResult {
  success: boolean;
  raw_value: string;
  parsed_value?: unknown;
  error?: string | null;
  attempted_format?: string | null;
  suggested_format?: string | null;
}

export interface CategoryResult {
  status: "matched" | "unresolved";
  category_id?: string | null;
  category_code?: string | null;
  rule_id?: string | null;
  source: string;
  default_account?: number | null;
  default_sub_account?: number | null;
}

export interface NormalizedLineItem {
  sort_order: number;
  normalized_payload: Record<string, unknown>;
  category: CategoryResult | null;
  unresolved_labels: string[];
  excluded_labels: string[];
  matched_mapping_ids: string[];
  cast_failures: CastResult[];
}

export interface NormalizationResult {
  normalized_document: Record<string, unknown>;
  promoted_columns: Record<string, unknown>;
  line_items: NormalizedLineItem[];
  unresolved_labels: string[];
  unresolved_categories: string[];
  cast_failures: CastResult[];
  effective_settings: EffectiveSettings | null;
}
