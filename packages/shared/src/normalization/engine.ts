/**
 * NormalizationEngine -- orchestrates the 3 normalization passes.
 * Pass 1: Field canonicalization (raw label -> canonical field + cast value)
 * Pass 2: Category assignment (line item -> category via rules)
 * Pass 3: Projection (normalized JSON -> promoted columns)
 */

import { CategoryAssigner } from "./category-assigner.js";
import { FieldMapper } from "./field-mapper.js";
import { Projector } from "./projector.js";
import { SettingsResolver } from "./settings-resolver.js";
import type {
  CastResult,
  EffectiveSettings,
  NormalizationResult,
  NormalizedLineItem,
  OrgConfig,
  SystemConfig,
} from "./types.js";
import { ValueCaster } from "./value-caster.js";

export class NormalizationEngine {
  private readonly caster = new ValueCaster();

  normalize(
    rawExtraction: Record<string, unknown>,
    orgConfig: OrgConfig,
    systemConfig?: SystemConfig | null,
  ): NormalizationResult {
    const fieldMapper = new FieldMapper(
      orgConfig.mappings as any[],
      orgConfig.fields as any[],
      systemConfig ? (systemConfig.mappings as any[]) : null,
      systemConfig ? (systemConfig.fields as any[]) : null,
    );
    const categoryAssigner = new CategoryAssigner(
      orgConfig.category_rules as any[],
      orgConfig.categories as any[],
      systemConfig ? (systemConfig.category_rules as any[]) : null,
      systemConfig ? (systemConfig.categories as any[]) : null,
    );

    const systemSettings = systemConfig?.system_settings ?? {};
    const baseSettings = SettingsResolver.resolveBase(
      systemSettings,
      orgConfig.org_settings,
      orgConfig.vendor_settings,
    );

    // Build field lookup for type info
    const allFields = [
      ...(systemConfig?.fields ?? []),
      ...orgConfig.fields,
    ] as any[];
    const fieldTypeMap = this.buildFieldTypeMap(allFields);

    const vendorName = this.extractVendorName(rawExtraction);

    // --- Pass 1: Field canonicalization ---
    const normalizedDoc: Record<string, unknown> = {};
    const allUnresolved: string[] = [];
    const allCastFailures: CastResult[] = [];

    // Process header
    const rawHeader = rawExtraction.header;
    if (rawHeader && typeof rawHeader === "object" && !Array.isArray(rawHeader)) {
      normalizedDoc.header = this.canonicalizeSection(
        rawHeader as Record<string, unknown>,
        "header",
        fieldMapper,
        fieldTypeMap,
        baseSettings,
        vendorName,
        allUnresolved,
        allCastFailures,
      );
    }

    // Process summary
    const rawSummary = rawExtraction.summary;
    if (rawSummary && typeof rawSummary === "object" && !Array.isArray(rawSummary)) {
      normalizedDoc.summary = this.canonicalizeSection(
        rawSummary as Record<string, unknown>,
        "summary",
        fieldMapper,
        fieldTypeMap,
        baseSettings,
        vendorName,
        allUnresolved,
        allCastFailures,
      );
    }

    // Process line items
    const rawItems = rawExtraction.line_items;
    const normalizedItems: NormalizedLineItem[] = [];
    const allUnresolvedCategories: string[] = [];

    const itemsList = Array.isArray(rawItems) ? rawItems : [];
    for (let idx = 0; idx < itemsList.length; idx++) {
      const rawItem = itemsList[idx];
      if (!rawItem || typeof rawItem !== "object") continue;

      const itemUnresolved: string[] = [];
      const itemExcluded: string[] = [];
      const itemMappingIds: string[] = [];
      const itemCastFailures: CastResult[] = [];

      const normalizedPayload: Record<string, unknown> = {};
      for (const [label, value] of Object.entries(
        rawItem as Record<string, unknown>,
      )) {
        const result = fieldMapper.mapLabel(label, "line_item", vendorName);

        if (result.status === "matched") {
          if (result.mapping_id) {
            itemMappingIds.push(result.mapping_id);
          }

          const effective = SettingsResolver.resolveForMapping(
            baseSettings,
            result.cast_options as Record<string, string>,
          );

          const fieldKey = result.canonical_field_key ?? label;
          const castResult = this.castValue(
            value,
            fieldKey,
            fieldTypeMap,
            effective,
          );

          if (castResult.success) {
            normalizedPayload[fieldKey] = castResult.parsed_value;
          } else {
            normalizedPayload[fieldKey] = castResult.raw_value;
            itemCastFailures.push(castResult);
            allCastFailures.push(castResult);
          }
        } else if (result.status === "excluded") {
          itemExcluded.push(label);
        } else {
          itemUnresolved.push(label);
          allUnresolved.push(label);
          normalizedPayload[label] = value;
        }
      }

      // --- Pass 2: Category assignment ---
      let catResult = categoryAssigner.assign(normalizedPayload, vendorName);
      if (catResult.status === "matched") {
        normalizedPayload.category = catResult.category_code;
      } else if (catResult.status === "unresolved") {
        const existingCategory = String(normalizedPayload.category ?? "");
        if (existingCategory) {
          catResult = categoryAssigner.lookupAccountByCode(existingCategory);
        } else {
          const desc = String(normalizedPayload.description ?? "");
          if (desc) {
            allUnresolvedCategories.push(desc);
          }
        }
      }

      normalizedItems.push({
        sort_order: idx,
        normalized_payload: normalizedPayload,
        category: catResult,
        unresolved_labels: itemUnresolved,
        excluded_labels: itemExcluded,
        matched_mapping_ids: itemMappingIds,
        cast_failures: itemCastFailures,
      });
    }

    normalizedDoc.line_items = normalizedItems.map(
      (item) => item.normalized_payload,
    );

    // --- Pass 3: Projection ---
    const promoted = Projector.project(normalizedDoc);

    return {
      normalized_document: normalizedDoc,
      promoted_columns: promoted,
      line_items: normalizedItems,
      unresolved_labels: allUnresolved,
      unresolved_categories: allUnresolvedCategories,
      cast_failures: allCastFailures,
      effective_settings: baseSettings,
    };
  }

  private canonicalizeSection(
    rawSection: Record<string, unknown>,
    sectionType: string,
    fieldMapper: FieldMapper,
    fieldTypeMap: Map<string, [string, Record<string, unknown>]>,
    baseSettings: EffectiveSettings,
    vendorName: string | null,
    allUnresolved: string[],
    allCastFailures: CastResult[],
  ): Record<string, unknown> {
    const normalized: Record<string, unknown> = {};

    for (const [label, value] of Object.entries(rawSection)) {
      const result = fieldMapper.mapLabel(label, sectionType, vendorName);

      if (result.status === "matched") {
        const effective = SettingsResolver.resolveForMapping(
          baseSettings,
          result.cast_options as Record<string, string>,
        );
        const fieldKey = result.canonical_field_key ?? label;
        const castResult = this.castValue(
          value,
          fieldKey,
          fieldTypeMap,
          effective,
        );
        if (castResult.success) {
          normalized[fieldKey] = castResult.parsed_value;
        } else {
          normalized[fieldKey] = castResult.raw_value;
          allCastFailures.push(castResult);
        }
      } else if (result.status === "excluded") {
        // Drop excluded fields
      } else {
        allUnresolved.push(label);
        normalized[label] = value;
      }
    }

    return normalized;
  }

  private castValue(
    value: unknown,
    fieldKey: string,
    fieldTypeMap: Map<string, [string, Record<string, unknown>]>,
    settings: EffectiveSettings,
  ): CastResult {
    const rawStr = value != null ? String(value) : "";
    const typeInfo = fieldTypeMap.get(fieldKey);
    const baseKind = typeInfo ? typeInfo[0] : "text";
    const parseHint = typeInfo ? typeInfo[1] : {};
    return this.caster.cast(rawStr, baseKind, parseHint, settings);
  }

  private buildFieldTypeMap(
    fields: any[],
  ): Map<string, [string, Record<string, unknown>]> {
    const result = new Map<string, [string, Record<string, unknown>]>();
    for (const f of fields) {
      const meta = (f.type_metadata as Record<string, unknown>) ?? {};
      const baseKind = (meta.base_kind as string) ?? "text";
      const parseHint = (meta.parse_hint as Record<string, unknown>) ?? {};
      result.set(f.field_key as string, [baseKind, parseHint]);
    }
    return result;
  }

  private extractVendorName(
    rawExtraction: Record<string, unknown>,
  ): string | null {
    const header = rawExtraction.header;
    if (header && typeof header === "object" && !Array.isArray(header)) {
      const h = header as Record<string, unknown>;
      return (h.vendor_name as string) ?? (h.vendor as string) ?? null;
    }
    return null;
  }
}
