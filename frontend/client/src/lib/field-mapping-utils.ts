// ---------------------------------------------------------------------------
// Field mapping utilities — merges raw_extraction with org config
// to produce a unified list of field entries for the Field Map panel.
// ---------------------------------------------------------------------------

/** Status of a raw label's mapping resolution. */
export type FieldStatus = "mapped" | "unmapped" | "excluded";

/** Section types matching the backend normalization engine. */
export type SectionType = "header" | "line_item" | "summary";

/** A single field entry shown in the Field Map panel. */
export type FieldEntry = {
  rawLabel: string;
  sectionType: SectionType;
  sampleValue: string;
  status: FieldStatus;
  canonicalFieldKey: string | null;
  canonicalDisplayName: string | null;
  valueTypeId: string | null;
  mappingId: string | null;
};

/** Minimal org field shape (matches backend GET /api/org/fields response). */
export type OrgField = {
  id: string;
  section_type: string;
  field_key: string;
  display_name: string;
  value_type_id: string;
  is_active: boolean;
};

/** Minimal org mapping shape (matches backend GET /api/org/mappings response). */
export type OrgMapping = {
  id: string;
  canonical_field_id: string;
  section_type: string;
  match_mode: string;
  match_value: string;
  vendor_name_pattern: string | null;
  is_active: boolean;
  is_ignored: boolean;
};

/** Minimal normalization setting shape. */
export type NormalizationSetting = {
  id: string;
  setting_key: string;
  value: string;
  vendor_name_pattern: string | null;
};

export const SETTING_KEYS = [
  "currency_code",
  "date_input_format",
  "date_display_format",
  "decimal_separator",
  "thousands_separator",
];

export type SettingTier = "sys" | "org" | "det" | "vndr";

export type EffectiveSetting = {
  key: string;
  value: string;
  tier: SettingTier;
};

/**
 * Resolve effective settings for a vendor, showing which tier each comes from.
 *
 * Priority (highest wins): vendor override > LLM detected > org default > system default
 */
export function resolveEffectiveSettings(
  allSettings: NormalizationSetting[],
  vendorName: string | null,
  systemDefaults: Record<string, string>,
  detectedSettings: Record<string, string> | null,
): EffectiveSetting[] {
  const orgDefaults = new Map<string, string>();
  const vendorOverrides = new Map<string, string>();

  for (const s of allSettings) {
    if (s.vendor_name_pattern == null) {
      orgDefaults.set(s.setting_key, s.value);
    } else if (vendorName && vendorMatchesSimple(vendorName, s.vendor_name_pattern)) {
      vendorOverrides.set(s.setting_key, s.value);
    }
  }

  return SETTING_KEYS.map((key) => {
    if (vendorOverrides.has(key)) {
      return { key, value: vendorOverrides.get(key)!, tier: "vndr" as const };
    }
    if (detectedSettings?.[key]) {
      return { key, value: detectedSettings[key], tier: "det" as const };
    }
    if (orgDefaults.has(key)) {
      return { key, value: orgDefaults.get(key)!, tier: "org" as const };
    }
    if (systemDefaults[key]) {
      return { key, value: systemDefaults[key], tier: "sys" as const };
    }
    // Fallback — should not happen if system defaults are seeded
    return { key, value: "—", tier: "sys" as const };
  });
}

/**
 * Build a unified list of field entries from raw_extraction + org config.
 *
 * For each raw label in each section, checks if a matching org_mapping exists
 * (exact match on match_value, case-insensitive). This is a simplified version
 * of the backend FieldMapper — sufficient for UI display but not authoritative.
 */
export function buildFieldEntries(
  rawExtraction: Record<string, unknown>,
  orgFields: OrgField[],
  orgMappings: OrgMapping[],
): FieldEntry[] {
  const fieldById = new Map(orgFields.map((f) => [f.id, f]));
  const entries: FieldEntry[] = [];

  // Build a lookup: (section_type, lowercase match_value) → mapping
  const mappingLookup = new Map<string, OrgMapping>();
  for (const m of orgMappings) {
    if (!m.is_active) continue;
    const key = `${m.section_type}::${m.match_value.toLowerCase()}`;
    // Higher priority (or first match) wins — backend sorts by priority desc
    if (!mappingLookup.has(key)) {
      mappingLookup.set(key, m);
    }
  }

  function processSection(sectionType: SectionType, data: Record<string, unknown>) {
    for (const [rawLabel, rawValue] of Object.entries(data)) {
      const lookupKey = `${sectionType}::${rawLabel.toLowerCase()}`;
      const mapping = mappingLookup.get(lookupKey);

      if (mapping) {
        if (mapping.is_ignored) {
          entries.push({
            rawLabel,
            sectionType,
            sampleValue: String(rawValue ?? ""),
            status: "excluded",
            canonicalFieldKey: null,
            canonicalDisplayName: null,
            valueTypeId: null,
            mappingId: mapping.id,
          });
        } else {
          const field = fieldById.get(mapping.canonical_field_id);
          entries.push({
            rawLabel,
            sectionType,
            sampleValue: String(rawValue ?? ""),
            status: "mapped",
            canonicalFieldKey: field?.field_key ?? null,
            canonicalDisplayName: field?.display_name ?? null,
            valueTypeId: field?.value_type_id ?? null,
            mappingId: mapping.id,
          });
        }
      } else {
        // Also check if the raw label itself is a canonical field key (direct match)
        const directField = orgFields.find(
          (f) => f.section_type === sectionType && f.field_key.toLowerCase() === rawLabel.toLowerCase()
        );
        if (directField) {
          entries.push({
            rawLabel,
            sectionType,
            sampleValue: String(rawValue ?? ""),
            status: "mapped",
            canonicalFieldKey: directField.field_key,
            canonicalDisplayName: directField.display_name,
            valueTypeId: directField.value_type_id,
            mappingId: null, // Direct match, no mapping record
          });
        } else {
          entries.push({
            rawLabel,
            sectionType,
            sampleValue: String(rawValue ?? ""),
            status: "unmapped",
            canonicalFieldKey: null,
            canonicalDisplayName: null,
            valueTypeId: null,
            mappingId: null,
          });
        }
      }
    }
  }

  // Process header
  const header = rawExtraction.header;
  if (header && typeof header === "object") {
    processSection("header", header as Record<string, unknown>);
  }

  // Process line items — use union of all keys across all items
  const lineItems = rawExtraction.line_items;
  if (Array.isArray(lineItems) && lineItems.length > 0) {
    const unionKeys = new Map<string, unknown>();
    for (const item of lineItems) {
      if (item && typeof item === "object") {
        for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
          if (!unionKeys.has(k)) unionKeys.set(k, v); // Use first occurrence as sample
        }
      }
    }
    processSection("line_item", Object.fromEntries(unionKeys));
  }

  // Process summary
  const summary = rawExtraction.summary;
  if (summary && typeof summary === "object") {
    processSection("summary", summary as Record<string, unknown>);
  }

  // Sort: unmapped first, then mapped, then excluded
  const statusOrder: Record<FieldStatus, number> = { unmapped: 0, mapped: 1, excluded: 2 };
  entries.sort((a, b) => statusOrder[a.status] - statusOrder[b.status]);

  return entries;
}

/** Simple SQL LIKE-style vendor match (% = wildcard, case-insensitive).
 *  Mirrors backend _utils.py: escape regex metacharacters first, then replace % placeholders. */
function vendorMatchesSimple(vendorName: string, pattern: string): boolean {
  const placeholder = "\x00";
  const safe = pattern.replace(/%/g, placeholder);
  const escaped = safe.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = "^" + escaped.replace(new RegExp(placeholder, "g"), ".*") + "$";
  return new RegExp(regex, "i").test(vendorName);
}
