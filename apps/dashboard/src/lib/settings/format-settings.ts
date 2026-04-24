/**
 * Phase 10 — org-wide display/export format preferences.
 *
 * Stored as three rows in `org_normalization_settings` (vendor_name_pattern
 * IS NULL; per-vendor overrides are deferred post-v1). Read at every render
 * entry point that formats dates or numbers, and at every Excel/CSV export.
 *
 * Defaults mirror the format_options table's `is_default = true` rows:
 *   date_display_format  → YYYY-MM-DD (ISO)
 *   decimal_separator    → "."
 *   thousands_separator  → ","
 * "auto" is accepted as a setting value (users may prefer it) but at render
 * time it collapses to the same US defaults — multi-locale auto-detection
 * is a post-v1 feature.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export const FORMAT_SETTING_KEYS = [
  "date_display_format",
  "decimal_separator",
  "thousands_separator",
] as const;

export type FormatSettingKey = (typeof FORMAT_SETTING_KEYS)[number];

export interface OrgFormatSettings {
  date_display_format: string;
  decimal_separator: string;
  thousands_separator: string;
}

/** Applied when no row exists yet — matches the format_options defaults. */
export const DEFAULT_FORMAT_SETTINGS: OrgFormatSettings = {
  date_display_format: "YYYY-MM-DD",
  decimal_separator: ".",
  thousands_separator: ",",
};

/**
 * Read the org's format preferences. Returns defaults when rows are missing
 * so callers can render without a null check. Any unexpected setting_key
 * rows are ignored — only the three Phase 10 keys are surfaced.
 */
export async function getOrgFormatSettings(
  supabase: SupabaseClient,
  orgId: string,
): Promise<OrgFormatSettings> {
  const { data, error } = await supabase
    .from("org_normalization_settings")
    .select("setting_key, value")
    .eq("org_id", orgId)
    .is("vendor_name_pattern", null)
    .in("setting_key", FORMAT_SETTING_KEYS as unknown as string[]);

  if (error) {
    // Log-and-default — a failed read shouldn't crash the dashboard render.
    // Downstream export code treats defaults as "no-op locale change".
    console.error("getOrgFormatSettings read failed", error);
    return { ...DEFAULT_FORMAT_SETTINGS };
  }

  const settings = { ...DEFAULT_FORMAT_SETTINGS };
  for (const row of (data ?? []) as Array<{ setting_key: string; value: string }>) {
    if ((FORMAT_SETTING_KEYS as readonly string[]).includes(row.setting_key)) {
      settings[row.setting_key as FormatSettingKey] = row.value;
    }
  }
  return settings;
}
