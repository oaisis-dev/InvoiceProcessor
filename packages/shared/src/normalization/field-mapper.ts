/**
 * FieldMapper -- resolve raw labels to canonical fields using 4 match modes.
 * Supports runtime fallback: checks org mappings first, then system mappings.
 */

import { normalizeText, vendorMatches } from "./_utils.js";
import type { MappingResult } from "./types.js";

interface MappingLike {
  id: string;
  section_type: string;
  match_mode: string;
  match_value: string;
  vendor_name_pattern: string | null;
  priority: number;
  is_active: boolean;
  is_ignored: boolean;
  canonical_field_id: string;
  cast_options: Record<string, unknown>;
}

interface FieldLike {
  id: string;
  section_type: string;
  field_key: string;
  is_active: boolean;
}

export class FieldMapper {
  private readonly orgMappings: MappingLike[];
  private readonly systemMappings: MappingLike[];
  private readonly fieldMap: Map<string, FieldLike>;
  private readonly fieldByKey: Map<string, FieldLike>;

  constructor(
    orgMappings: MappingLike[],
    orgFields: FieldLike[],
    systemMappings?: MappingLike[] | null,
    systemFields?: FieldLike[] | null,
  ) {
    this.orgMappings = [...orgMappings].sort(
      (a, b) => b.priority - a.priority,
    );
    this.systemMappings = [...(systemMappings ?? [])].sort(
      (a, b) => b.priority - a.priority,
    );

    this.fieldMap = new Map();
    for (const f of systemFields ?? []) {
      this.fieldMap.set(f.id, f);
    }
    for (const f of orgFields) {
      this.fieldMap.set(f.id, f);
    }

    this.fieldByKey = new Map();
    for (const f of systemFields ?? []) {
      if (f.is_active) {
        this.fieldByKey.set(`${f.section_type}:${f.field_key.toLowerCase()}`, f);
      }
    }
    for (const f of orgFields) {
      if (f.is_active) {
        this.fieldByKey.set(`${f.section_type}:${f.field_key.toLowerCase()}`, f);
      }
    }
  }

  mapLabel(
    rawLabel: string,
    sectionType: string,
    vendorName?: string | null,
  ): MappingResult {
    // Try org mappings first
    const orgResult = this.matchIn(
      this.orgMappings,
      rawLabel,
      sectionType,
      vendorName ?? null,
      "org",
    );
    if (orgResult) return orgResult;

    // Fall back to system mappings
    const sysResult = this.matchIn(
      this.systemMappings,
      rawLabel,
      sectionType,
      vendorName ?? null,
      "system_fallback",
    );
    if (sysResult) return sysResult;

    // Direct field key match
    const field = this.fieldByKey.get(
      `${sectionType}:${rawLabel.toLowerCase()}`,
    );
    if (field) {
      return {
        status: "matched",
        canonical_field_id: field.id,
        canonical_field_key: field.field_key,
        cast_options: {},
        source: "direct_field_key",
      };
    }

    return { status: "unresolved", cast_options: {}, source: "" };
  }

  private matchIn(
    mappings: MappingLike[],
    rawLabel: string,
    sectionType: string,
    vendorName: string | null,
    source: string,
  ): MappingResult | null {
    for (const mapping of mappings) {
      if (!mapping.is_active) continue;
      if (mapping.section_type !== sectionType) continue;
      if (!this.matches(rawLabel, mapping, vendorName)) continue;

      if (mapping.is_ignored) {
        return {
          status: "excluded",
          mapping_id: mapping.id,
          cast_options: {},
          source,
        };
      }

      const fieldObj = this.fieldMap.get(mapping.canonical_field_id);
      return {
        status: "matched",
        canonical_field_id: mapping.canonical_field_id,
        canonical_field_key: fieldObj?.field_key ?? null,
        cast_options: mapping.cast_options ?? {},
        mapping_id: mapping.id,
        source,
      };
    }
    return null;
  }

  private matches(
    rawLabel: string,
    mapping: MappingLike,
    vendorName: string | null,
  ): boolean {
    if (mapping.vendor_name_pattern) {
      if (!vendorName) return false;
      if (!vendorMatches(vendorName, mapping.vendor_name_pattern)) return false;
    }

    const mode = mapping.match_mode;
    const value = mapping.match_value;

    if (mode === "exact") {
      return rawLabel.toLowerCase() === value.toLowerCase();
    } else if (mode === "normalized_exact") {
      return normalizeText(rawLabel) === normalizeText(value);
    } else if (mode === "contains") {
      return rawLabel.toLowerCase().includes(value.toLowerCase());
    } else if (mode === "regex") {
      try {
        return new RegExp(value, "i").test(rawLabel);
      } catch {
        return false;
      }
    }

    return false;
  }
}
