/**
 * Projector -- extract promoted columns from normalized document JSON.
 */

export const PROMOTED_COLUMNS: Record<string, [string, string]> = {
  invoice_number: ["header", "invoice_number"],
  invoice_date: ["header", "invoice_date"],
  vendor_name: ["header", "vendor_name"],
  currency: ["header", "currency"],
  total_amount: ["summary", "total_amount"],
  subtotal_amount: ["summary", "subtotal_amount"],
  tax_amount_total: ["summary", "tax_amount"],
  freight_amount: ["summary", "freight_amount"],
  shipping_amount: ["summary", "shipping_amount"],
  discount_amount: ["summary", "discount_amount"],
};

const NUMERIC_COLUMNS = new Set([
  "total_amount",
  "subtotal_amount",
  "tax_amount_total",
  "freight_amount",
  "shipping_amount",
  "discount_amount",
]);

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

    for (const [colName, [section, fieldKey]] of Object.entries(
      PROMOTED_COLUMNS,
    )) {
      const sectionData = normalizedDocument[section!];
      if (sectionData && typeof sectionData === "object" && !Array.isArray(sectionData)) {
        const value = (sectionData as Record<string, unknown>)[fieldKey!];
        if (value != null) {
          promoted[colName] = coerceForColumn(colName, value);
        }
      }
    }

    return promoted;
  }
}
