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

export interface SelectedExportInvoice {
  id: string;
  status: string | null;
  vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  total_amount: number | null;
  normalized_document: Record<string, unknown> | null;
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
 *   1. invoice.normalized_document[section_type][field_key]
 *   2. The matching native DB column if it's one of the few we store flat
 *   3. null
 */
function resolveFieldValue(
  invoice: SelectedExportInvoice,
  column: ExportColumn,
): unknown {
  const doc = invoice.normalized_document;
  if (doc && typeof doc === "object") {
    const section = (doc as Record<string, unknown>)[column.section_type];
    if (section && typeof section === "object" && !Array.isArray(section)) {
      const raw = (section as Record<string, unknown>)[column.field_key];
      if (raw !== undefined && raw !== null && raw !== "") return raw;
    }
  }

  switch (column.field_key) {
    case "vendor_name":
      return invoice.vendor_name;
    case "invoice_number":
      return invoice.invoice_number;
    case "invoice_date":
      return invoice.invoice_date;
    case "total_amount":
      return invoice.total_amount;
    default:
      return null;
  }
}

function hasNormalizedPayload(invoice: SelectedExportInvoice): boolean {
  const doc = invoice.normalized_document;
  if (!doc || typeof doc !== "object") return false;
  const header = (doc as Record<string, unknown>).header;
  const summary = (doc as Record<string, unknown>).summary;
  const hasHeader =
    header && typeof header === "object" && !Array.isArray(header) &&
    Object.keys(header as Record<string, unknown>).length > 0;
  const hasSummary =
    summary && typeof summary === "object" && !Array.isArray(summary) &&
    Object.keys(summary as Record<string, unknown>).length > 0;
  return Boolean(hasHeader || hasSummary);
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

export function buildExportRow(
  invoice: SelectedExportInvoice,
  columns: ExportColumn[],
): ExportRow {
  const cells = columns.map((col) =>
    buildCell(resolveFieldValue(invoice, col), col),
  );
  return {
    invoiceId: invoice.id,
    cells,
    missingExtractedData: !hasNormalizedPayload(invoice),
  };
}

export function buildExportRows(
  invoices: SelectedExportInvoice[],
  columns: ExportColumn[],
): ExportRow[] {
  return invoices.map((inv) => buildExportRow(inv, columns));
}
