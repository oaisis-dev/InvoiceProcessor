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
  section_type: "header" | "summary";
  /** canonical_value_types.code — "string" | "number" | "currency_amount" | "date" | "boolean" | "enum" | "json" */
  value_type_code: string;
  type_metadata: Record<string, unknown>;
}

const DEFAULT_COLUMNS: ExportColumn[] = [
  { field_key: "invoice_number", display_name: "Invoice Number", section_type: "header", value_type_code: "string", type_metadata: {} },
  { field_key: "invoice_date", display_name: "Invoice Date", section_type: "header", value_type_code: "date", type_metadata: {} },
  { field_key: "vendor_name", display_name: "Vendor Name", section_type: "header", value_type_code: "string", type_metadata: {} },
  { field_key: "currency", display_name: "Currency", section_type: "header", value_type_code: "string", type_metadata: {} },
  { field_key: "subtotal_amount", display_name: "Subtotal", section_type: "summary", value_type_code: "currency_amount", type_metadata: {} },
  { field_key: "tax_amount", display_name: "Tax Amount", section_type: "summary", value_type_code: "currency_amount", type_metadata: {} },
  { field_key: "total_amount", display_name: "Total Amount", section_type: "summary", value_type_code: "currency_amount", type_metadata: {} },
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
  if (row.section_type !== "header" && row.section_type !== "summary") {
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
    section_type: row.section_type as "header" | "summary",
    value_type_code: valueType?.code ?? "string",
    type_metadata: row.type_metadata ?? {},
  };
}

function sortColumns(columns: ExportColumn[]): ExportColumn[] {
  // Header fields first, then summary. Within each section, preserve DB sort_order
  // (which the caller has already applied) — here we just group by section.
  const header = columns.filter((c) => c.section_type === "header");
  const summary = columns.filter((c) => c.section_type === "summary");
  return [...header, ...summary];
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
    .in("section_type", ["header", "summary"])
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
    .in("section_type", ["header", "summary"])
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
