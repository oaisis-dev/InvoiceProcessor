/**
 * Shared row-building pipeline for the "Export selected invoices" flow.
 *
 * Both the preview endpoint and the .xlsx download endpoint hit this module
 * so that what the user sees in the browser is byte-for-byte what lands in
 * the spreadsheet. If the display and the file diverge, it's a bug here.
 *
 * Each cell carries three representations:
 *   - `raw`:     JS value for exceljs (Date | number | string | null)
 *   - `display`: pre-formatted string the preview table shows
 *   - `numFmt`:  Excel number format (applied by the xlsx generator)
 *
 * Keeping all three in one pass means the display string and the Excel
 * output come from the same formatCell() call — no double-formatting drift.
 */

import { formatCell } from "./format-cell";
import type { ExportColumn } from "./load-columns";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * The invoice shape consumed by the export pipeline.
 *
 * Native scalar columns are all promoted from `normalized_document` by
 * packages/shared/src/normalization/projector.ts (see PROMOTED_COLUMNS there),
 * so they should be in sync for any invoice processed after migration 0033.
 * For older invoices where `normalized_document` is empty, the promoted
 * columns are the only source of data.
 *
 * Keep this in sync with:
 *   - INVOICE_SELECT_COLUMNS in prepare-export.ts
 *   - PROMOTED_COLUMN_MAP below
 *   - Projector.PROMOTED_COLUMNS (authoritative upstream)
 */
export interface SelectedExportInvoice {
  id: string;
  status: string | null;
  normalized_document: Record<string, unknown> | null;
  raw_extraction: Record<string, unknown> | null;
  // Promoted native columns (header section)
  vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  currency: string | null;
  // Promoted native columns (summary section)
  total_amount: number | null;
  subtotal_amount: number | null;
  tax_amount_total: number | null;
  freight_amount: number | null;
  shipping_amount: number | null;
  discount_amount: number | null;
}

/**
 * Canonical (section, field_key) → native column on `invoices`.
 *
 * Mirrors Projector.PROMOTED_COLUMNS inverted: that table maps
 * native column → (section, field_key), we go the other direction.
 *
 * Note the `tax_amount` → `tax_amount_total` rename: the canonical
 * field in org_canonical_fields is `tax_amount` but the promoted
 * column was named `tax_amount_total` to avoid colliding with the
 * line-item-level `tax_amount`.
 */
export const PROMOTED_COLUMN_MAP: {
  header: Record<string, keyof SelectedExportInvoice>;
  summary: Record<string, keyof SelectedExportInvoice>;
} = {
  header: {
    invoice_number: "invoice_number",
    invoice_date: "invoice_date",
    vendor_name: "vendor_name",
    currency: "currency",
  },
  summary: {
    total_amount: "total_amount",
    subtotal_amount: "subtotal_amount",
    tax_amount: "tax_amount_total",
    freight_amount: "freight_amount",
    shipping_amount: "shipping_amount",
    discount_amount: "discount_amount",
  },
};

/**
 * Line item row used by the "Line Items" worksheet.
 *
 * Column set is hardcoded (Step 3 scope) — dynamic line-item columns from
 * `org_canonical_fields` where section_type='line_item' are deferred.
 */
export interface ExportLineItem {
  invoice_id: string;
  sort_order: number | null;
  item_code: string | null;
  description: string | null;
  quantity: number | null;
  size: string | null;
  unit: string | null;
  unit_price: number | null;
  extended_price: number | null;
  tax_amount: number | null;
  category: string | null;
  account: number | null;
  sub_account: number | null;
}

export interface ExportCell {
  /** JS value written into the xlsx workbook. */
  raw: string | number | Date | null;
  /** Display string shown in the preview table — must match what Excel renders. */
  display: string;
  /** Excel number format string (numbers + dates only). */
  numFmt?: string;
  /** "right" for numeric-like columns, undefined otherwise. */
  align?: "right";
}

export interface ExportRow {
  invoiceId: string;
  /** Parallel to the `columns` array the rows were built against. */
  cells: ExportCell[];
  /**
   * True when the invoice had no normalized_document payload and we had
   * to fall back to native DB columns for every value. The preview uses
   * this to surface a "not yet extracted" warning.
   */
  missingExtractedData: boolean;
}

// ---------------------------------------------------------------------------
// Value resolution
// ---------------------------------------------------------------------------

/**
 * Resolve the raw value for one (invoice, column) pair.
 *
 * Preference order:
 *   1. Promoted native column on the invoices row (when the canonical
 *      field_key has an entry in PROMOTED_COLUMN_MAP). Uses the map rather
 *      than a blind `invoice[field_key]` lookup so that
 *        (a) the `tax_amount` → `tax_amount_total` rename is respected, and
 *        (b) an org-defined custom field can't accidentally collide with a
 *            non-field column on invoices (e.g. `status`, `id`).
 *   2. invoice.normalized_document[section_type][field_key] — the JSONB
 *      source of truth for any field not promoted to a native column.
 *   3. null.
 */
function resolveFieldValue(
  invoice: SelectedExportInvoice,
  column: ExportColumn,
): unknown {
  // 1. Native promoted column (only for header/summary sections)
  const sectionMap = column.section_type === "header" || column.section_type === "summary"
    ? PROMOTED_COLUMN_MAP[column.section_type]
    : undefined;
  const nativeKey = sectionMap?.[column.field_key];
  if (nativeKey) {
    const raw = invoice[nativeKey];
    if (raw !== undefined && raw !== null && raw !== "") return raw;
  }

  // 2. normalized_document[section_type][field_key]
  const doc = invoice.normalized_document;
  if (doc && typeof doc === "object") {
    const section = (doc as Record<string, unknown>)[column.section_type];
    if (section && typeof section === "object" && !Array.isArray(section)) {
      const raw = (section as Record<string, unknown>)[column.field_key];
      if (raw !== undefined && raw !== null && raw !== "") return raw;
    }
  }

  // 3. raw_extraction[field_key] — flat OCR output fallback
  const ext = invoice.raw_extraction;
  if (ext && typeof ext === "object") {
    // Try the extraction sub-object first (OCR service nests under "extraction")
    const nested = (ext as Record<string, unknown>).extraction;
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      const raw = (nested as Record<string, unknown>)[column.field_key];
      if (raw !== undefined && raw !== null && raw !== "") return raw;
    }
    // Then try top-level
    const raw = (ext as Record<string, unknown>)[column.field_key];
    if (raw !== undefined && raw !== null && raw !== "") return raw;
  }

  // 4. nothing
  return null;
}

// ---------------------------------------------------------------------------
// Cell formatting
// ---------------------------------------------------------------------------

function buildCell(raw: unknown, column: ExportColumn): ExportCell {
  const { value, numFmt } = formatCell(
    raw,
    column.value_type_code,
    column.type_metadata,
  );

  const display = cellToDisplayString(value, column.value_type_code);

  const align: "right" | undefined =
    column.value_type_code === "currency_amount" ||
    column.value_type_code === "number"
      ? "right"
      : undefined;

  return { raw: value, display, numFmt, align };
}

/**
 * Pure display-string formatting used by the preview table.
 *
 * This mirrors what ExcelJS will render when given the same (value, numFmt)
 * pair — so the preview cell text matches the opened .xlsx cell text.
 */
function cellToDisplayString(
  value: string | number | Date | null,
  valueTypeCode: string,
): string {
  if (value == null) return "";

  if (value instanceof Date) {
    return formatDateYYYYMMDD(value);
  }

  if (typeof value === "number") {
    if (valueTypeCode === "currency_amount") {
      return formatCurrencyUSD(value);
    }
    return formatNumber(value);
  }

  return String(value);
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatDateYYYYMMDD(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

const CURRENCY_FORMATTER = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});

function formatCurrencyUSD(n: number): string {
  return CURRENCY_FORMATTER.format(n);
}

function formatNumber(n: number): string {
  return NUMBER_FORMATTER.format(n);
}

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

/**
 * Build rows for a single invoice. If the column schema includes line_item
 * columns, the invoice is expanded into N rows (one per line item) with
 * invoice-level fields repeated on each row. If there are no line items,
 * a single row with empty line-item cells is produced.
 */
export function buildExportRow(
  invoice: SelectedExportInvoice,
  columns: ExportColumn[],
  lineItems?: ExportLineItem[],
): ExportRow[] {
  const hasLineItemCols = columns.some((c) => c.section_type === "line_item");
  const invoiceLineItems = lineItems?.filter((li) => li.invoice_id === invoice.id) ?? [];

  // If no line item columns or no line items, produce one row
  if (!hasLineItemCols || invoiceLineItems.length === 0) {
    const cells = columns.map((col) =>
      buildCell(
        col.section_type === "line_item" ? null : resolveFieldValue(invoice, col),
        col,
      ),
    );
    const missingExtractedData =
      cells.length > 0 && cells.every((c) => c.raw === null);
    return [{ invoiceId: invoice.id, cells, missingExtractedData }];
  }

  // Expand: one row per line item, invoice fields repeated
  return invoiceLineItems.map((li) => {
    const cells = columns.map((col) => {
      if (col.section_type === "line_item") {
        const val = (li as unknown as Record<string, unknown>)[col.field_key] ?? null;
        return buildCell(val, col);
      }
      return buildCell(resolveFieldValue(invoice, col), col);
    });
    return { invoiceId: invoice.id, cells, missingExtractedData: false };
  });
}

export function buildExportRows(
  invoices: SelectedExportInvoice[],
  columns: ExportColumn[],
  lineItems?: ExportLineItem[],
): ExportRow[] {
  return invoices.flatMap((inv) => buildExportRow(inv, columns, lineItems));
}
