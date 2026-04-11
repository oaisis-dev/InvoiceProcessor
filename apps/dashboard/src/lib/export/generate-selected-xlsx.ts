/**
 * Generate an .xlsx workbook from pre-built export rows.
 *
 * Sheet 1 "Invoices":
 *   One row per invoice, columns driven by org_canonical_fields
 *   (header + summary). This module is intentionally dumb here — it does
 *   not resolve values, it does not call formatCell(), and it does not
 *   know what an invoice is. All of that lives in `build-rows.ts` so the
 *   preview and the file are guaranteed to show the same cell values.
 *
 * Sheet 2 "Line Items":
 *   One row per line item, grouped by invoice. First column is the
 *   invoice number (looked up from the parent invoice); the rest are a
 *   hardcoded set (Step 3 scope — dynamic line-item canonical columns
 *   are deferred). Omitted entirely when `lineItems` is empty.
 */

import ExcelJS from "exceljs";
import type { ExportColumn } from "./load-columns";
import type {
  ExportLineItem,
  ExportRow,
  SelectedExportInvoice,
} from "./build-rows";
import { formatCell } from "./format-cell";

export type { SelectedExportInvoice } from "./build-rows";

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const HEADER_FILL: ExcelJS.FillPattern = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "F3F4F6" },
};
const HEADER_BORDER: Partial<ExcelJS.Borders> = {
  bottom: { style: "thin", color: { argb: "D1D5DB" } },
};

const CURRENCY_FORMAT = "$#,##0.00";
const NUMBER_FORMAT = "#,##0.##";

// ---------------------------------------------------------------------------
// Line-item column schema (hardcoded for Step 3)
// ---------------------------------------------------------------------------

interface LineItemColumnSpec {
  header: string;
  /** Key into ExportLineItem. */
  key: keyof ExportLineItem;
  /** Excel number format, if any. */
  numFmt?: string;
  /** Right-align numeric cells. */
  align?: "right";
}

const LINE_ITEM_COLUMNS: LineItemColumnSpec[] = [
  { header: "Item Code", key: "item_code" },
  { header: "Description", key: "description" },
  { header: "Qty", key: "quantity", numFmt: NUMBER_FORMAT, align: "right" },
  // Size sits between Qty and Unit to match generate-category-xlsx.ts.
  { header: "Size", key: "size" },
  { header: "Unit", key: "unit" },
  { header: "Unit Price", key: "unit_price", numFmt: CURRENCY_FORMAT, align: "right" },
  { header: "Extended Price", key: "extended_price", numFmt: CURRENCY_FORMAT, align: "right" },
  { header: "Tax", key: "tax_amount", numFmt: CURRENCY_FORMAT, align: "right" },
  { header: "Category", key: "category" },
  { header: "Account", key: "account", numFmt: NUMBER_FORMAT, align: "right" },
  { header: "Sub Account", key: "sub_account", numFmt: NUMBER_FORMAT, align: "right" },
];

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface GenerateXlsxOptions {
  /** Invoices used to resolve Invoice # on the Line Items sheet. */
  invoices: SelectedExportInvoice[];
  /**
   * Flat list of line items, already grouped by invoice_id in
   * prepare-export.ts (sorted by invoice_id then sort_order).
   * When empty, the Line Items sheet is skipped entirely.
   */
  lineItems: ExportLineItem[];
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export async function generateSelectedInvoicesXlsx(
  columns: ExportColumn[],
  rows: ExportRow[],
  options: GenerateXlsxOptions = { invoices: [], lineItems: [] },
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();

  // ===== Sheet 1: Invoices =====
  writeInvoicesSheet(workbook, columns, rows);

  // ===== Sheet 2: Line Items (skip when empty) =====
  if (options.lineItems.length > 0) {
    writeLineItemsSheet(workbook, options.invoices, options.lineItems);
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

// ---------------------------------------------------------------------------
// Sheet 1 — Invoices
// ---------------------------------------------------------------------------

function writeInvoicesSheet(
  workbook: ExcelJS.Workbook,
  columns: ExportColumn[],
  rows: ExportRow[],
): void {
  const sheet = workbook.addWorksheet("Invoices");

  // --- Header row ---
  const headerRow = sheet.addRow(columns.map((c) => c.display_name));
  headerRow.eachCell((cell) => {
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    cell.border = HEADER_BORDER;
  });
  sheet.views = [{ state: "frozen", ySplit: 1, xSplit: 0 }];

  // --- Data rows ---
  for (const row of rows) {
    const excelRow = sheet.addRow(row.cells.map((c) => c.raw));
    row.cells.forEach((cell, idx) => {
      const target = excelRow.getCell(idx + 1);
      if (cell.numFmt) target.numFmt = cell.numFmt;
      if (cell.align === "right") {
        target.alignment = { horizontal: "right" };
      }
    });
  }

  autoSizeColumns(sheet);
}

// ---------------------------------------------------------------------------
// Sheet 2 — Line Items
// ---------------------------------------------------------------------------

function writeLineItemsSheet(
  workbook: ExcelJS.Workbook,
  invoices: SelectedExportInvoice[],
  lineItems: ExportLineItem[],
): void {
  const sheet = workbook.addWorksheet("Line Items");

  // Build an id → display-invoice-# map once so per-row lookups are O(1).
  const invoiceNumberById = new Map<string, string>();
  for (const inv of invoices) {
    invoiceNumberById.set(inv.invoice_number ?? "", inv.invoice_number ?? "");
    invoiceNumberById.set(inv.id, inv.invoice_number ?? inv.id);
  }

  // --- Header row: "Invoice #" + line item columns ---
  const headers = ["Invoice #", ...LINE_ITEM_COLUMNS.map((c) => c.header)];
  const headerRow = sheet.addRow(headers);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    cell.border = HEADER_BORDER;
  });
  sheet.views = [{ state: "frozen", ySplit: 1, xSplit: 0 }];

  // Right-align the header cells of numeric columns.
  LINE_ITEM_COLUMNS.forEach((col, idx) => {
    if (col.align === "right") {
      headerRow.getCell(idx + 2).alignment = { horizontal: "right" };
    }
  });

  // --- Data rows ---
  for (const item of lineItems) {
    const invoiceNumber = invoiceNumberById.get(item.invoice_id) ?? item.invoice_id;

    const rowValues: (string | number | null)[] = [invoiceNumber];
    for (const col of LINE_ITEM_COLUMNS) {
      // formatCell handles the formula-injection guard + type coercion so the
      // Line Items sheet stays in sync with the Invoices sheet's behaviour.
      const valueTypeCode = col.numFmt === CURRENCY_FORMAT
        ? "currency_amount"
        : col.numFmt === NUMBER_FORMAT
          ? "number"
          : "string";
      const formatted = formatCell(item[col.key], valueTypeCode);
      const raw = formatted.value;
      // ExcelJS accepts Date | number | string | null here, but our line-item
      // columns don't carry dates — narrow for type safety.
      if (raw instanceof Date) {
        rowValues.push(raw.toISOString().slice(0, 10));
      } else {
        rowValues.push(raw);
      }
    }

    const excelRow = sheet.addRow(rowValues);
    LINE_ITEM_COLUMNS.forEach((col, idx) => {
      // +2 because column 1 is Invoice #
      const target = excelRow.getCell(idx + 2);
      if (col.numFmt) target.numFmt = col.numFmt;
      if (col.align === "right") {
        target.alignment = { horizontal: "right" };
      }
    });
  }

  autoSizeColumns(sheet);
}

// ---------------------------------------------------------------------------
// Shared — column auto-width
// ---------------------------------------------------------------------------

function autoSizeColumns(sheet: ExcelJS.Worksheet): void {
  sheet.columns.forEach((col) => {
    let maxLen = 10;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const len =
        cell.value instanceof Date
          ? 10
          : String(cell.value ?? "").length;
      if (len > maxLen) maxLen = len;
    });
    col.width = Math.min(maxLen + 2, 40);
  });
}
