/**
 * Sync guardrail for build-rows.ts::PROMOTED_COLUMN_MAP.
 *
 * The dashboard's export pipeline mirrors the Projector's PROMOTED_KEYS
 * table (packages/shared/src/normalization/projector.ts). If those two
 * drift apart on a shared entry, the export preview and the xlsx file
 * will silently show blank cells for the affected promoted field — the
 * exact bug the original commit a3c0c28 fixed.
 *
 * Post-PR #74, the shapes diverged intentionally:
 *   - Upstream narrowed to 4 indexed columns (vendor_name, invoice_number,
 *     invoice_date, total_amount). User-added canonical fields stay in
 *     normalized_document.details only — no flat column upstream.
 *   - Upstream dropped the `{section, fieldKey}` tuple in favor of a flat
 *     `{nativeCol: fieldKey}` map; it no longer tracks section.
 *   - The dashboard still promotes more columns (subtotal_amount, tax_amount
 *     → tax_amount_total rename, freight/shipping/discount) because older
 *     invoices pre-normalization rely on the flat columns for exports.
 *
 * That means the guardrail is now a ONE-way check: every upstream entry must
 * exist in the local map with a matching native column. The dashboard is
 * allowed to promote extras that upstream doesn't.
 */

import { describe, expect, it } from "vitest";
// Cross-package relative import. Both files are zero-dependency, pure-data
// modules — importing projector.ts here does not drag in DB clients or
// side-effects. If this ever breaks because the paths move, fix the import,
// don't delete the test.
import { PROMOTED_KEYS } from "../../../../../packages/shared/src/normalization/projector";
import { PROMOTED_COLUMN_MAP } from "./build-rows";

/**
 * Flatten PROMOTED_COLUMN_MAP into `fieldKey → nativeCol`.
 *
 * Upstream no longer tracks section, so the comparison key is just
 * fieldKey. Header + summary don't share any field_keys today, so
 * flattening is lossless. If a future fieldKey starts appearing in two
 * sections (unlikely — canonical field_keys are globally unique by
 * system_canonical_fields.field_key), this flatten would collide and the
 * test would surface the drift anyway.
 */
function flattenLocalMap(): Map<string, string> {
  const flat = new Map<string, string>();
  for (const [, fields] of Object.entries(PROMOTED_COLUMN_MAP)) {
    for (const [fieldKey, nativeCol] of Object.entries(fields)) {
      flat.set(fieldKey, nativeCol);
    }
  }
  return flat;
}

/**
 * Flatten Projector.PROMOTED_KEYS into `fieldKey → nativeCol`.
 *
 * Upstream's shape is `Record<nativeCol, fieldKey>`, so we invert it.
 */
function flattenUpstreamMap(): Map<string, string> {
  const flat = new Map<string, string>();
  for (const [nativeCol, fieldKey] of Object.entries(PROMOTED_KEYS)) {
    flat.set(fieldKey, nativeCol);
  }
  return flat;
}

describe("PROMOTED_COLUMN_MAP sync guardrail", () => {
  it("every upstream projector entry has a matching local map entry", () => {
    const local = flattenLocalMap();
    const upstream = flattenUpstreamMap();

    const missing: string[] = [];
    for (const [fieldKey, nativeCol] of upstream) {
      if (!local.has(fieldKey)) {
        missing.push(`${fieldKey} → ${nativeCol}`);
      }
    }
    expect(
      missing,
      `Upstream entries missing from PROMOTED_COLUMN_MAP: ${missing.join(", ")}`,
    ).toEqual([]);
  });

  it("native column names match on every shared field_key entry", () => {
    const local = flattenLocalMap();
    const upstream = flattenUpstreamMap();

    const mismatches: string[] = [];
    for (const [fieldKey, upstreamNative] of upstream) {
      const localNative = local.get(fieldKey);
      if (localNative != null && localNative !== upstreamNative) {
        mismatches.push(
          `${fieldKey}: local="${localNative}" upstream="${upstreamNative}"`,
        );
      }
    }
    expect(
      mismatches,
      `Native column mismatches between projector and PROMOTED_COLUMN_MAP: ${mismatches.join("; ")}`,
    ).toEqual([]);
  });

  it("covers the known tax_amount → tax_amount_total rename", () => {
    // Dashboard-only regression anchor post-PR #74. Upstream no longer
    // promotes tax_amount (stays in normalized_document.details). Keep
    // the check on the local side so accidental rename attempts still
    // fail the suite.
    const local = flattenLocalMap();
    expect(local.get("tax_amount")).toBe("tax_amount_total");
  });
});
