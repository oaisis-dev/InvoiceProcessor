/**
 * Sync guardrail for build-rows.ts::PROMOTED_COLUMN_MAP.
 *
 * The dashboard's export pipeline mirrors the Projector's PROMOTED_KEYS
 * table (packages/shared/src/normalization/projector.ts) inverted from
 * db-column → field_key into field_key → db-column. If the two drift apart,
 * the export preview and the xlsx file will silently show blank cells for
 * promoted fields whose mapping changed upstream — exactly the bug that
 * motivated commit a3c0c28.
 *
 * This test fails the moment either side changes without the other.
 *
 * Note: PROMOTED_COLUMN_MAP can legitimately include more entries than
 * PROMOTED_KEYS — migration 0033 added six summary-level native columns
 * (subtotal_amount, tax_amount_total, freight_amount, shipping_amount,
 * discount_amount, currency) that the Phase 0b projector stopped writing
 * but that the export pipeline still reads as a fallback for pre-0057
 * rows. The guardrail therefore only asserts that every projector entry
 * has a matching map entry, not strict equality.
 */

import { describe, expect, it } from "vitest";
// Cross-package relative import. Both files are zero-dependency, pure-data
// modules — importing projector.ts here does not drag in DB clients or
// side-effects. If this ever breaks because the paths move, fix the import,
// don't delete the test.
import { PROMOTED_KEYS } from "../../../../../packages/shared/src/normalization/projector";
import { PROMOTED_COLUMN_MAP } from "./build-rows";

describe("PROMOTED_COLUMN_MAP sync guardrail", () => {
  it("every projector PROMOTED_KEYS entry has a matching local map entry", () => {
    const missing: string[] = [];
    for (const [dbColumn, fieldKey] of Object.entries(PROMOTED_KEYS)) {
      const localNative = PROMOTED_COLUMN_MAP[fieldKey];
      if (localNative !== dbColumn) {
        missing.push(
          `${fieldKey} → expected "${dbColumn}", got ${JSON.stringify(localNative)}`,
        );
      }
    }
    expect(
      missing,
      `Projector PROMOTED_KEYS not reflected in PROMOTED_COLUMN_MAP: ${missing.join("; ")}`,
    ).toEqual([]);
  });

  it("covers the known tax_amount → tax_amount_total rename", () => {
    // Regression anchor: this specific rename is the reason we use an
    // explicit map instead of a blind invoice[field_key] lookup. Migration
    // 0057 stopped projecting tax_amount_total but the DB column stays, and
    // pre-0057 rows still rely on the map to hit the right native column.
    expect(PROMOTED_COLUMN_MAP.tax_amount).toBe("tax_amount_total");
  });
});
