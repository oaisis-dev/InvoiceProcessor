/**
 * Sync guardrail for build-rows.ts::PROMOTED_COLUMN_MAP.
 *
 * The dashboard's export pipeline mirrors the Projector's PROMOTED_COLUMNS
 * table (packages/shared/src/normalization/projector.ts), inverted from
 * native-column → (section, field_key) into (section, field_key) → native
 * column. If those two drift apart, the export preview and the xlsx file
 * will silently show blank cells for promoted fields whose mapping has
 * changed upstream — exactly the bug we fixed in commit a3c0c28.
 *
 * This test fails the moment either side changes without the other.
 */

import { describe, expect, it } from "vitest";
// Cross-package relative import. Both files are zero-dependency, pure-data
// modules — importing projector.ts here does not drag in DB clients or
// side-effects. If this ever breaks because the paths move, fix the import,
// don't delete the test.
import { PROMOTED_COLUMNS } from "../../../../../packages/shared/src/normalization/projector";
import { PROMOTED_COLUMN_MAP } from "./build-rows";

/**
 * Flatten PROMOTED_COLUMN_MAP into a Map<`${section}:${field_key}`, native>
 * for easy bi-directional comparisons.
 */
function flattenLocalMap(): Map<string, string> {
  const flat = new Map<string, string>();
  for (const [section, fields] of Object.entries(PROMOTED_COLUMN_MAP)) {
    for (const [fieldKey, nativeCol] of Object.entries(fields)) {
      flat.set(`${section}:${fieldKey}`, nativeCol);
    }
  }
  return flat;
}

/**
 * Flatten Projector.PROMOTED_COLUMNS into the same shape.
 *
 * Projector's shape is `Record<nativeCol, [section, fieldKey]>`, so we
 * invert it here — (section, fieldKey) → nativeCol.
 */
function flattenUpstreamMap(): Map<string, string> {
  const flat = new Map<string, string>();
  for (const [nativeCol, [section, fieldKey]] of Object.entries(
    PROMOTED_COLUMNS,
  )) {
    flat.set(`${section}:${fieldKey}`, nativeCol);
  }
  return flat;
}

describe("PROMOTED_COLUMN_MAP sync guardrail", () => {
  it("every upstream projector entry has a matching local map entry", () => {
    const local = flattenLocalMap();
    const upstream = flattenUpstreamMap();

    const missing: string[] = [];
    for (const [key, nativeCol] of upstream) {
      if (!local.has(key)) {
        missing.push(`${key} → ${nativeCol}`);
      }
    }
    expect(missing, `Upstream entries missing from PROMOTED_COLUMN_MAP: ${missing.join(", ")}`)
      .toEqual([]);
  });

  it("every local map entry has a matching upstream projector entry", () => {
    const local = flattenLocalMap();
    const upstream = flattenUpstreamMap();

    const extras: string[] = [];
    for (const [key, nativeCol] of local) {
      if (!upstream.has(key)) {
        extras.push(`${key} → ${nativeCol}`);
      }
    }
    expect(extras, `Local PROMOTED_COLUMN_MAP entries not in projector: ${extras.join(", ")}`)
      .toEqual([]);
  });

  it("native column names match on every shared (section, field_key) entry", () => {
    const local = flattenLocalMap();
    const upstream = flattenUpstreamMap();

    const mismatches: string[] = [];
    for (const [key, upstreamNative] of upstream) {
      const localNative = local.get(key);
      if (localNative != null && localNative !== upstreamNative) {
        mismatches.push(
          `${key}: local="${localNative}" upstream="${upstreamNative}"`,
        );
      }
    }
    expect(
      mismatches,
      `Native column mismatches between projector and PROMOTED_COLUMN_MAP: ${mismatches.join("; ")}`,
    ).toEqual([]);
  });

  it("covers the known tax_amount → tax_amount_total rename", () => {
    // Regression anchor: this specific rename is the reason we use an
    // explicit map instead of a blind invoice[field_key] lookup. If someone
    // renames the native column upstream, they'll have to update both places.
    const local = flattenLocalMap();
    const upstream = flattenUpstreamMap();
    expect(local.get("summary:tax_amount")).toBe("tax_amount_total");
    expect(upstream.get("summary:tax_amount")).toBe("tax_amount_total");
  });
});
