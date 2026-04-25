/**
 * Load the column schema used by the multi-invoice "Export to Excel" flow.
 *
 * Columns come from org_canonical_fields (header + summary sections only),
 * filtered to is_active + show_in_export, and sorted. Each column carries the
 * value_type code so the exporter can pick the right number format.
 *
 * Fallback order:
 *   1. org_canonical_fields for the org
 *   2. system_canonical_fields (templates) if the org has none
 *   3. A hardcoded default list if both above are empty / unreachable
 *      (e.g. a brand-new install where seeds haven't run yet)
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export interface ExportColumn {
  /** Stable key used to look up the value on an invoice payload. */
  field_key: string;
  /** Human-readable header — written into the Excel header row. */
  display_name: string;
  /** Section on the normalized document this field lives under. */
  section_type: "header" | "summary" | "line_item";
  /** canonical_value_types.code — "string" | "number" | "currency_amount" | "date" | "boolean" | "enum" | "json" */
  value_type_code: string;
  type_metadata: Record<string, unknown>;
}

const DEFAULT_COLUMNS: ExportColumn[] = [
  // Header fields
  { field_key: "invoice_number", display_name: "Invoice Number", section_type: "header", value_type_code: "string", type_metadata: {} },
  { field_key: "invoice_date", display_name: "Invoice Date", section_type: "header", value_type_code: "date", type_metadata: {} },
  { field_key: "due_date", display_name: "Due Date", section_type: "header", value_type_code: "date", type_metadata: {} },
  { field_key: "vendor_name", display_name: "Vendor Name", section_type: "header", value_type_code: "string", type_metadata: {} },
  { field_key: "vendor_address", display_name: "Vendor Address", section_type: "header", value_type_code: "string", type_metadata: {} },
  { field_key: "vendor_phone", display_name: "Vendor Phone", section_type: "header", value_type_code: "string", type_metadata: {} },
  { field_key: "vendor_email", display_name: "Vendor Email", section_type: "header", value_type_code: "string", type_metadata: {} },
  { field_key: "customer_name", display_name: "Customer Name", section_type: "header", value_type_code: "string", type_metadata: {} },
  { field_key: "customer_address", display_name: "Customer Address", section_type: "header", value_type_code: "string", type_metadata: {} },
  { field_key: "currency", display_name: "Currency", section_type: "header", value_type_code: "string", type_metadata: {} },
  { field_key: "payment_terms", display_name: "Payment Terms", section_type: "header", value_type_code: "string", type_metadata: {} },
  { field_key: "purchase_order_number", display_name: "PO Number", section_type: "header", value_type_code: "string", type_metadata: {} },
  // Summary fields
  { field_key: "subtotal_amount", display_name: "Subtotal", section_type: "summary", value_type_code: "currency_amount", type_metadata: {} },
  { field_key: "tax_amount", display_name: "Tax Amount", section_type: "summary", value_type_code: "currency_amount", type_metadata: {} },
  { field_key: "tax_rate", display_name: "Tax Rate", section_type: "summary", value_type_code: "number", type_metadata: {} },
  { field_key: "total_amount", display_name: "Total Amount", section_type: "summary", value_type_code: "currency_amount", type_metadata: {} },
  { field_key: "freight_amount", display_name: "Freight", section_type: "summary", value_type_code: "currency_amount", type_metadata: {} },
  { field_key: "shipping_amount", display_name: "Shipping", section_type: "summary", value_type_code: "currency_amount", type_metadata: {} },
  { field_key: "discount_amount", display_name: "Discount", section_type: "summary", value_type_code: "currency_amount", type_metadata: {} },
  // Line item fields
  { field_key: "item_code", display_name: "Item Code", section_type: "line_item", value_type_code: "string", type_metadata: {} },
  { field_key: "description", display_name: "Description", section_type: "line_item", value_type_code: "string", type_metadata: {} },
  { field_key: "quantity", display_name: "Qty", section_type: "line_item", value_type_code: "number", type_metadata: {} },
  { field_key: "size", display_name: "Size", section_type: "line_item", value_type_code: "string", type_metadata: {} },
  { field_key: "unit", display_name: "Unit", section_type: "line_item", value_type_code: "string", type_metadata: {} },
  { field_key: "unit_of_measure", display_name: "UOM", section_type: "line_item", value_type_code: "string", type_metadata: {} },
  { field_key: "unit_price", display_name: "Unit Price", section_type: "line_item", value_type_code: "currency_amount", type_metadata: {} },
  { field_key: "extended_price", display_name: "Extended Price", section_type: "line_item", value_type_code: "currency_amount", type_metadata: {} },
  { field_key: "tax_amount", display_name: "Line Tax", section_type: "line_item", value_type_code: "currency_amount", type_metadata: {} },
  { field_key: "category", display_name: "Category", section_type: "line_item", value_type_code: "string", type_metadata: {} },
  { field_key: "account", display_name: "Account", section_type: "line_item", value_type_code: "number", type_metadata: {} },
  { field_key: "sub_account", display_name: "Sub Account", section_type: "line_item", value_type_code: "number", type_metadata: {} },
];

type FieldRow = {
  field_key: string;
  display_name: string;
  section_type: string;
  type_metadata: Record<string, unknown> | null;
  sort_order: number;
  canonical_value_types: { code: string } | { code: string }[] | null;
};

function rowToColumn(row: FieldRow): ExportColumn | null {
  if (row.section_type !== "header" && row.section_type !== "summary" && row.section_type !== "line_item") {
    return null;
  }
  // Supabase's typed join returns an object for to-one and an array for to-many.
  // FK → canonical_value_types is to-one, but generated types sometimes widen
  // to an array, so handle both shapes.
  const valueType = Array.isArray(row.canonical_value_types)
    ? row.canonical_value_types[0]
    : row.canonical_value_types;
  return {
    field_key: row.field_key,
    display_name: row.display_name,
    section_type: row.section_type as "header" | "summary" | "line_item",
    value_type_code: valueType?.code ?? "string",
    type_metadata: row.type_metadata ?? {},
  };
}

function sortColumns(columns: ExportColumn[]): ExportColumn[] {
  const header = columns.filter((c) => c.section_type === "header");
  const summary = columns.filter((c) => c.section_type === "summary");
  const lineItem = columns.filter((c) => c.section_type === "line_item");
  return [...header, ...summary, ...lineItem];
}

export type ColumnSource = "org" | "system" | "default";

export interface LoadedColumns {
  columns: ExportColumn[];
  /**
   * Where the schema came from. Anything other than "org" means we're
   * showing a fallback and the preview should flag that to the user.
   */
  source: ColumnSource;
}

export async function loadExportColumns(
  supabase: SupabaseClient,
  orgId: string,
): Promise<LoadedColumns> {
  // Try org-specific schema first.
  const orgResult = await supabase
    .from("org_canonical_fields")
    .select(
      "field_key, display_name, section_type, type_metadata, sort_order, canonical_value_types(code)",
    )
    .eq("org_id", orgId)
    .eq("is_active", true)
    .eq("show_in_export", true)
    .in("section_type", ["header", "summary", "line_item"])
    .order("section_type", { ascending: true })
    .order("sort_order", { ascending: true });

  if (!orgResult.error && orgResult.data && orgResult.data.length > 0) {
    const cols = (orgResult.data as unknown as FieldRow[])
      .map(rowToColumn)
      .filter((c): c is ExportColumn => c !== null);
    if (cols.length > 0) return { columns: sortColumns(cols), source: "org" };
  }

  // Fall back to system template fields (new orgs without seed).
  const sysResult = await supabase
    .from("system_canonical_fields")
    .select(
      "field_key, display_name, section_type, type_metadata, sort_order, canonical_value_types(code)",
    )
    .eq("is_active", true)
    .eq("show_in_export", true)
    .in("section_type", ["header", "summary", "line_item"])
    .order("section_type", { ascending: true })
    .order("sort_order", { ascending: true });

  if (!sysResult.error && sysResult.data && sysResult.data.length > 0) {
    const cols = (sysResult.data as unknown as FieldRow[])
      .map(rowToColumn)
      .filter((c): c is ExportColumn => c !== null);
    if (cols.length > 0) return { columns: sortColumns(cols), source: "system" };
  }

  // Ultimate fallback — hardcoded minimal set.
  return { columns: DEFAULT_COLUMNS, source: "default" };
}
