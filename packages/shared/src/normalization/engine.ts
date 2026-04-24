/**
 * NormalizationEngine — pass-through over the OCR's canonical_extraction.
 *
 * Phase 0b + 3 merged rewrite:
 *  - Input: CanonicalExtraction (header+summary canonicals) + per-line canonicals.
 *  - Pass 1: ValueCaster (idempotent) — trust canonical values from OCR; parse
 *            only when the incoming value is clearly not-yet-canonical.
 *  - Pass 2: Projector — promote indexed subset (vendor_name/invoice_number/
 *            invoice_date/total_amount) into flat column values.
 *  - Extras (`canonical_extraction.details.extra_fields` + per-line extras)
 *    are preserved verbatim. No FieldMapper invocation on the hot path
 *    (FieldMapper class retained for potential post-v1 reuse).
 *
 * Output: normalized_document = { details, line_items } (flat shape).
 */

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

/** Shape the engine receives from SmartExtract via StepContext. */
export interface EngineCanonicalInput {
  /** Header + summary canonical values, flat-merged by field_key. */
  details: Record<string, unknown>;
  /** Meta attributes that don't participate in casting. */
  document_type?: string;
  is_invoice_confidence?: number;
}

export class NormalizationEngine {
  private readonly caster = new ValueCaster();

  normalize(
    canonical: EngineCanonicalInput,
    lineItems: Record<string, unknown>[],
    orgConfig: OrgConfig,
    systemConfig?: SystemConfig | null,
  ): NormalizationResult {
    const systemSettings = systemConfig?.system_settings ?? {};
    const baseSettings = SettingsResolver.resolveBase(
      systemSettings,
      orgConfig.org_settings,
      orgConfig.vendor_settings,
    );

    const allFields = [
      ...(systemConfig?.fields ?? []),
      ...orgConfig.fields,
    ] as any[];
    const fieldTypeMap = this.buildFieldTypeMap(allFields);

    const castFailures: CastResult[] = [];

    // --- Pass 1a: cast header + summary canonical values ---
    const castDetails = this.castSection(
      canonical.details,
      fieldTypeMap,
      baseSettings,
      castFailures,
    );

    // --- Pass 1b: cast per-line canonical values ---
    const normalizedLineItems: NormalizedLineItem[] = lineItems.map(
      (raw, idx) => {
        const itemFailures: CastResult[] = [];
        const castPayload = this.castSection(
          raw,
          fieldTypeMap,
          baseSettings,
          itemFailures,
        );
        castFailures.push(...itemFailures);
        return {
          sort_order: idx,
          normalized_payload: castPayload,
          category: null, // category assignment deferred (classify hollow in v1)
          unresolved_labels: [], // FieldMapper not invoked — no unresolved labels generated
          excluded_labels: [],
          matched_mapping_ids: [],
          cast_failures: itemFailures,
        };
      },
    );

    const normalizedDoc: Record<string, unknown> = {
      details: castDetails,
      line_items: normalizedLineItems.map((li) => li.normalized_payload),
    };

    // --- Pass 2: flat column promotion from normalized_document.details ---
    const promoted = Projector.project(normalizedDoc);

    return {
      normalized_document: normalizedDoc,
      promoted_columns: promoted,
      line_items: normalizedLineItems,
      unresolved_labels: [],
      unresolved_categories: [],
      cast_failures: castFailures,
      effective_settings: baseSettings,
    };
  }

  /**
   * Cast each key in a section (header+summary flat-merged OR a single line
   * item). Preserves `extra_fields` verbatim. Idempotent — values already in
   * canonical shape pass through unchanged.
   */
  private castSection(
    section: Record<string, unknown>,
    fieldTypeMap: Map<string, [string, Record<string, unknown>]>,
    settings: EffectiveSettings,
    failures: CastResult[],
  ): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(section ?? {})) {
      if (key === "extra_fields") {
        // Preserve extras verbatim (no per-key casting — values are labeled by
        // literal PDF labels, not canonical field_keys).
        out[key] = value ?? {};
        continue;
      }
      const cast = this.castValue(value, key, fieldTypeMap, settings);
      if (cast.success) {
        out[key] = cast.parsed_value;
      } else {
        out[key] = cast.raw_value;
        failures.push(cast);
      }
    }
    if (!("extra_fields" in out)) out.extra_fields = {};
    return out;
  }

  private castValue(
    value: unknown,
    fieldKey: string,
    fieldTypeMap: Map<string, [string, Record<string, unknown>]>,
    settings: EffectiveSettings,
  ): CastResult {
    const typeInfo = fieldTypeMap.get(fieldKey);
    const baseKind = typeInfo ? typeInfo[0] : "text";
    const parseHint = typeInfo ? typeInfo[1] : {};

    // Idempotency: pass canonical values through unchanged.
    if (value === null || value === undefined) {
      return { success: true, raw_value: "", parsed_value: value };
    }
    if (isAlreadyCanonical(value, baseKind)) {
      return {
        success: true,
        raw_value: String(value),
        parsed_value: value,
      };
    }

    // Preserve native numeric/boolean values when we don't have a canonical
    // spec for this field (baseKind defaulted to "text") — the LLM emitted a
    // typed value via `extra='allow'` on the dynamic model, and stringifying
    // it via castText would regress a `tax_rate: 8.25` number to "8.25".
    // Happens for fields the dynamic model accepts but the system seed
    // doesn't define (tax_rate today, any future org-specific addition).
    if (
      !typeInfo
      && (typeof value === "number" || typeof value === "boolean")
    ) {
      return {
        success: true,
        raw_value: String(value),
        parsed_value: value,
      };
    }

    const rawStr = String(value);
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
}

/**
 * True iff `value` is already in canonical shape for the given data_type.
 * Idempotency check: avoids re-parsing OCR's already-canonicalised values.
 */
function isAlreadyCanonical(value: unknown, baseKind: string): boolean {
  switch (baseKind) {
    case "numeric":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "date":
      // ISO 8601 date string `YYYY-MM-DD`.
      return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
    case "text":
      return typeof value === "string";
    case "json":
      return typeof value === "object" && value !== null;
    default:
      return false;
  }
}
