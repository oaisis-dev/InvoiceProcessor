/**
 * Projector — promote a fixed-indexed subset of canonical values into flat columns.
 *
 * Phase 0b rewrite: reads flat `normalized_document.details` instead of the
 * old section-nested `{header, summary}` shape. Four indexed columns promoted:
 *   invoices.vendor_name, invoice_number, invoice_date, total_amount.
 *
 * User-added canonical fields stay in `normalized_document.details` only — no
 * flat column, no metadata mirror (see Storage Model in the plan).
 */

/**
 * Indexed flat columns on the `invoices` table, keyed by the canonical field_key in details.
 * Exported so downstream consumers (export pipeline, tests) can stay in sync.
 */
export const PROMOTED_KEYS: Record<string, string> = {
  // db column name : canonical field_key in normalized_document.details
  vendor_name: "vendor_name",
  invoice_number: "invoice_number",
  invoice_date: "invoice_date",
  total_amount: "total_amount",
};

const NUMERIC_COLUMNS = new Set(["total_amount"]);

function coerceForColumn(colName: string, value: unknown): unknown {
  if (value == null) return null;
  if (NUMERIC_COLUMNS.has(colName)) {
    if (typeof value === "number") return Math.round(value * 100) / 100;
    try {
      const num = parseFloat(String(value).replace(/,/g, ""));
      if (isNaN(num)) return null;
      return Math.round(num * 100) / 100;
    } catch {
      return null;
    }
  }
  return value;
}

export class Projector {
  static project(
    normalizedDocument: Record<string, unknown>,
  ): Record<string, unknown> {
    const promoted: Record<string, unknown> = {};

    const details = normalizedDocument.details;
    if (!details || typeof details !== "object" || Array.isArray(details)) {
      return promoted;
    }
    const detailsObj = details as Record<string, unknown>;

    for (const [colName, fieldKey] of Object.entries(PROMOTED_KEYS)) {
      const value = detailsObj[fieldKey];
      if (value != null) {
        promoted[colName] = coerceForColumn(colName, value);
      }
    }

    return promoted;
  }
}
