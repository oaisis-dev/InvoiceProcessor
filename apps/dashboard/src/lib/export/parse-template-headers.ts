/**
 * Parse headers from an uploaded XLSX file.
 * Reads the first row of the first sheet and detects types from sample data.
 */

export interface ParsedHeader {
  header: string;
  columnIndex: number;
  detectedType: "string" | "number" | "date" | "currency_amount" | "boolean";
}

export async function parseTemplateHeaders(
  buffer: ArrayBuffer,
): Promise<ParsedHeader[]> {
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  const headerRow = sheet.getRow(1);
  if (!headerRow) return [];

  const headers: ParsedHeader[] = [];

  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const header = cell.text?.trim();
    if (!header) return;

    // Detect type from sample data (rows 2-6)
    let detectedType: ParsedHeader["detectedType"] = "string";
    for (let r = 2; r <= Math.min(6, sheet.rowCount); r++) {
      const sampleCell = sheet.getCell(r, colNumber);
      const val = sampleCell.value;
      if (val == null || val === "") continue;

      if (typeof val === "number") {
        // Check if it looks like currency (has numFmt with $ or 2 decimal places)
        const fmt = sampleCell.numFmt ?? "";
        if (fmt.includes("$") || fmt.includes("#,##0.00")) {
          detectedType = "currency_amount";
        } else {
          detectedType = "number";
        }
        break;
      }
      if (val instanceof Date || (typeof val === "string" && /^\d{4}-\d{2}-\d{2}/.test(val))) {
        detectedType = "date";
        break;
      }
      if (typeof val === "boolean") {
        detectedType = "boolean";
        break;
      }
      // Default to string
      break;
    }

    headers.push({
      header,
      columnIndex: colNumber - 1,
      detectedType,
    });
  });

  return headers;
}

/**
 * Known system field mappings for fuzzy matching.
 */
const KNOWN_FIELD_ALIASES: Record<string, string[]> = {
  // Header fields
  vendor_name: ["vendor", "vendor name", "supplier", "supplier name", "company", "payee"],
  invoice_number: ["invoice #", "invoice no", "invoice number", "inv #", "inv no", "bill number", "bill #", "bill no"],
  invoice_date: ["invoice date", "date", "bill date", "inv date"],
  due_date: ["due date", "payment due", "due", "pay by"],
  vendor_address: ["vendor address", "supplier address", "address", "remit to"],
  vendor_phone: ["vendor phone", "phone", "phone number", "tel"],
  vendor_email: ["vendor email", "email", "e-mail"],
  customer_name: ["customer", "customer name", "bill to", "ship to", "location"],
  customer_address: ["customer address", "delivery address", "ship to address"],
  currency: ["currency", "curr", "ccy"],
  payment_terms: ["payment terms", "terms", "net terms"],
  purchase_order_number: ["po number", "po #", "purchase order", "po", "p.o."],
  // Summary fields
  total_amount: ["total", "total amount", "amount", "grand total", "balance due", "amount due"],
  subtotal_amount: ["subtotal", "sub total", "sub-total", "net amount"],
  tax_amount: ["tax", "tax amount", "sales tax", "vat", "gst"],
  tax_rate: ["tax rate", "tax rate %", "tax %", "vat rate"],
  freight_amount: ["freight", "freight amount", "delivery charge"],
  shipping_amount: ["shipping", "shipping amount", "shipping cost"],
  discount_amount: ["discount", "discount amount"],
  // Line item fields
  description: ["description", "item description", "item", "product", "item name", "line description"],
  item_code: ["item code", "sku", "product code", "part number", "part #", "code"],
  quantity: ["qty", "quantity", "case qty", "cases", "count", "units"],
  unit_price: ["unit price", "unit cost", "price", "cost", "rate", "each"],
  extended_price: ["extension", "extended price", "ext price", "line total", "ext amount", "amount"],
  unit: ["unit", "uom", "unit of measure", "measure", "pack size"],
  category: ["category", "gl description", "account name", "expense type", "class"],
  account: ["account", "gl code", "gl account", "acct", "account #", "account number"],
  sub_account: ["sub account", "sub acct", "sub-account", "department", "dept"],
};

/**
 * Attempt to match a header string to a known canonical field_key.
 */
export function matchHeaderToFieldKey(header: string): string | null {
  const normalized = header.toLowerCase().trim();
  for (const [fieldKey, aliases] of Object.entries(KNOWN_FIELD_ALIASES)) {
    if (aliases.includes(normalized) || normalized === fieldKey.replace(/_/g, " ")) {
      return fieldKey;
    }
  }
  return null;
}
