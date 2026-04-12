/**
 * Pure transform from a PreviewResponse payload into a Univer IWorkbookData
 * snapshot. No Univer runtime imports — type-only — so this module stays
 * out of the main bundle and is trivially unit-testable in jsdom.
 *
 * Consumed by univer-mount.tsx, which hands the result straight to
 * univerAPI.createWorkbook().
 *
 * IMPORTANT: the shape returned here intentionally mirrors the known-working
 * toWorkbookData() in components/spreadsheet/univer/workbook-data.ts — a
 * previous version set a rich workbook-level `styles` map with arbitrary
 * string IDs referenced from each cell's `s` field, which sent Univer 0.20
 * into infinite recursion and a "Maximum call stack size exceeded" crash.
 * We keep styles INLINE on each cell (`s: IStyleData` object, not string
 * lookup) and omit the top-level `styles` dictionary entirely.
 */

import type { IWorkbookData } from "@univerjs/presets";

// ---------------------------------------------------------------------------
// Wire types — kept in sync with the preview branch of
// /api/invoices/export-selected/route.ts.
// ---------------------------------------------------------------------------

export interface PreviewColumn {
  field_key: string;
  display_name: string;
  section_type: "header" | "summary";
  value_type_code: string;
}

export interface PreviewCell {
  display: string;
  align: "right" | null;
}

export interface PreviewRow {
  invoice_id: string;
  cells: PreviewCell[];
  missing_extracted_data: boolean;
}

export interface PreviewLineItem {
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

export interface PreviewInvoiceMeta {
  id: string;
  status: string | null;
  vendor_name: string | null;
  invoice_number: string | null;
}

export interface PreviewResponse {
  columns: PreviewColumn[];
  rows: PreviewRow[];
  invoices: PreviewInvoiceMeta[];
  line_items: PreviewLineItem[];
  warnings: Array<{ code: string; message: string }>;
  column_source: "org" | "system" | "default";
  counts: {
    requested: number;
    resolved: number;
    missing: number;
    inaccessible: number;
    line_items: number;
  };
}

// ---------------------------------------------------------------------------
// Univer numeric enum constants — inlined so this module stays type-only
// and never imports the sheets engine.
//
//   HorizontalAlign.LEFT = 1
//   HorizontalAlign.RIGHT = 3
//   BooleanNumber.TRUE = 1
// ---------------------------------------------------------------------------

const ALIGN_LEFT = 1;
const ALIGN_RIGHT = 3;
const BOOL_TRUE = 1;

const CURRENCY_FORMAT = "$#,##0.00";
const DATE_FORMAT = "yyyy-mm-dd";
const NUMBER_FORMAT = "#,##0.00";

const HEADER_FILL_RGB = "#F1F3F4";

// Column-width sizing (pixels).
// Formula: max(headerLen, longestCellLen) * 8 + 32, clamped [80, 300].
const COL_MIN_PX = 80;
const COL_MAX_PX = 300;
const COL_PX_PER_CHAR = 8;
const COL_PAD_PX = 32;

// ---------------------------------------------------------------------------
// Line-item column schema. Order is LOCKED to match generate-selected-xlsx.ts
// (sheet "Line Items"): 12 columns with Size at index 4.
// ---------------------------------------------------------------------------

export const LINE_ITEM_COLUMN_ORDER = [
  "Invoice #",
  "Item Code",
  "Description",
  "Qty",
  "Size",
  "Unit",
  "Unit Price",
  "Extended Price",
  "Tax",
  "Category",
  "Account",
  "Sub Account",
] as const;

// ---------------------------------------------------------------------------
// Style shapes (inline on each cell via ICellData.s)
//
// We keep these as small literal objects rather than string-ID lookups.
// Univer 0.20 recursively resolves workbook-level `styles` map entries in a
// way that crashed when we used arbitrary string IDs — inline works.
// ---------------------------------------------------------------------------

interface IStyleLite {
  bl?: number;
  bg?: { rgb: string };
  ht?: number;
  n?: { pattern: string };
}

const HEADER_STYLE: IStyleLite = {
  bl: BOOL_TRUE,
  bg: { rgb: HEADER_FILL_RGB },
  ht: ALIGN_LEFT,
};

function styleForCell(
  valueTypeCode: string,
  explicitAlign: "right" | null,
): IStyleLite {
  if (valueTypeCode === "currency_amount") {
    return { n: { pattern: CURRENCY_FORMAT }, ht: ALIGN_RIGHT };
  }
  if (valueTypeCode === "number") {
    return { n: { pattern: NUMBER_FORMAT }, ht: ALIGN_RIGHT };
  }
  if (valueTypeCode === "date") {
    return {
      n: { pattern: DATE_FORMAT },
      ht: explicitAlign === "right" ? ALIGN_RIGHT : ALIGN_LEFT,
    };
  }
  return { ht: ALIGN_LEFT };
}

// ---------------------------------------------------------------------------
// Line-item column specs (header + accessor + style)
// ---------------------------------------------------------------------------

interface LineItemSpec {
  header: string;
  get: (
    item: PreviewLineItem,
    invoiceNumberById: Map<string, string>,
  ) => string | number | null;
  style: IStyleLite;
}

const LEFT_STYLE: IStyleLite = { ht: ALIGN_LEFT };
const CURRENCY_STYLE: IStyleLite = {
  n: { pattern: CURRENCY_FORMAT },
  ht: ALIGN_RIGHT,
};
const NUMBER_STYLE: IStyleLite = {
  n: { pattern: NUMBER_FORMAT },
  ht: ALIGN_RIGHT,
};

const LINE_ITEM_SPECS: LineItemSpec[] = [
  {
    header: "Invoice #",
    get: (item, map) => map.get(item.invoice_id) ?? item.invoice_id,
    style: LEFT_STYLE,
  },
  { header: "Item Code", get: (i) => i.item_code, style: LEFT_STYLE },
  { header: "Description", get: (i) => i.description, style: LEFT_STYLE },
  { header: "Qty", get: (i) => i.quantity, style: NUMBER_STYLE },
  { header: "Size", get: (i) => i.size, style: LEFT_STYLE },
  { header: "Unit", get: (i) => i.unit, style: LEFT_STYLE },
  { header: "Unit Price", get: (i) => i.unit_price, style: CURRENCY_STYLE },
  {
    header: "Extended Price",
    get: (i) => i.extended_price,
    style: CURRENCY_STYLE,
  },
  { header: "Tax", get: (i) => i.tax_amount, style: CURRENCY_STYLE },
  { header: "Category", get: (i) => i.category, style: LEFT_STYLE },
  { header: "Account", get: (i) => i.account, style: NUMBER_STYLE },
  { header: "Sub Account", get: (i) => i.sub_account, style: NUMBER_STYLE },
];

// ---------------------------------------------------------------------------
// Column auto-sizing
// ---------------------------------------------------------------------------

function widthForLongest(longest: number): number {
  const raw = longest * COL_PX_PER_CHAR + COL_PAD_PX;
  return Math.max(COL_MIN_PX, Math.min(COL_MAX_PX, raw));
}

function maxCharLenInColumn<T>(
  items: T[],
  stringify: (item: T) => string,
  headerLen: number,
): number {
  let longest = headerLen;
  for (const item of items) {
    const s = stringify(item);
    if (s.length > longest) longest = s.length;
  }
  return longest;
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

export function buildWorkbookData(preview: PreviewResponse): IWorkbookData {
  const sheetOrder: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sheets: Record<string, any> = {};

  const invoicesSheetId = "invoices-sheet";
  sheets[invoicesSheetId] = buildInvoicesSheet(invoicesSheetId, preview);
  sheetOrder.push(invoicesSheetId);

  if (preview.line_items.length > 0) {
    const lineItemsSheetId = "line-items-sheet";
    sheets[lineItemsSheetId] = buildLineItemsSheet(lineItemsSheetId, preview);
    sheetOrder.push(lineItemsSheetId);
  }

  // Minimal workbook shape — matches the known-working toWorkbookData in
  // components/spreadsheet/univer/workbook-data.ts. Do NOT add appVersion,
  // locale, styles map, resources, or defaultStyle at this level: Univer
  // 0.20 processes extra fields in ways that caused the stack overflow.
  return {
    id: "invoice-export-workbook",
    name: "Invoice Export",
    sheetOrder,
    sheets,
  } as unknown as IWorkbookData;
}

// ---------------------------------------------------------------------------
// Sheet 1 — Invoices
// ---------------------------------------------------------------------------

function buildInvoicesSheet(id: string, preview: PreviewResponse) {
  const { columns, rows } = preview;
  const columnCount = Math.max(columns.length, 1);
  const rowCount = Math.max(rows.length + 1, 20);

  // cellData[row][col] = { v, s }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cellData: Record<number, Record<number, any>> = {};

  // Header row (row 0) — inline bold/fill style.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const headerRow: Record<number, any> = {};
  columns.forEach((col, c) => {
    headerRow[c] = { v: col.display_name, s: HEADER_STYLE };
  });
  cellData[0] = headerRow;

  // Data rows
  rows.forEach((row, rIdx) => {
    const r = rIdx + 1;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rowCells: Record<number, any> = {};
    row.cells.forEach((cell, c) => {
      const colDef = columns[c];
      if (!colDef) return;
      const style = styleForCell(colDef.value_type_code, cell.align);
      const isEmpty = cell.display === "" || cell.display == null;
      rowCells[c] = { v: isEmpty ? "\u2014" : cell.display, s: style };
    });
    cellData[r] = rowCells;
  });

  // Column widths — auto from longest display string.
  const columnData: Record<number, { w: number }> = {};
  columns.forEach((col, c) => {
    const longest = maxCharLenInColumn(
      rows,
      (row) => row.cells[c]?.display ?? "",
      col.display_name.length,
    );
    columnData[c] = { w: widthForLongest(longest) };
  });

  return {
    id,
    name: "Invoices",
    cellData,
    columnData,
    rowCount,
    columnCount,
    defaultRowHeight: 22,
    defaultColumnWidth: 120,
    showGridlines: 1 as const,
    freeze: { startRow: 1, startColumn: 0, xSplit: 0, ySplit: 1 },
    rowHeader: { width: 40 },
    columnHeader: { height: 22 },
    defaultStyle: { fs: 12 },
  };
}

// ---------------------------------------------------------------------------
// Sheet 2 — Line Items
// ---------------------------------------------------------------------------

function buildLineItemsSheet(id: string, preview: PreviewResponse) {
  const { line_items, invoices } = preview;

  const invoiceNumberById = new Map<string, string>();
  for (const inv of invoices) {
    invoiceNumberById.set(inv.id, inv.invoice_number ?? inv.id);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cellData: Record<number, Record<number, any>> = {};

  // Header row
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const headerRow: Record<number, any> = {};
  LINE_ITEM_SPECS.forEach((spec, c) => {
    headerRow[c] = { v: spec.header, s: HEADER_STYLE };
  });
  cellData[0] = headerRow;

  // Data rows
  line_items.forEach((item, rIdx) => {
    const r = rIdx + 1;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rowCells: Record<number, any> = {};
    LINE_ITEM_SPECS.forEach((spec, c) => {
      const raw = spec.get(item, invoiceNumberById);
      const isEmpty = raw == null || raw === "";
      rowCells[c] = { v: isEmpty ? "\u2014" : raw, s: spec.style };
    });
    cellData[r] = rowCells;
  });

  // Column widths from longest display per column.
  const columnData: Record<number, { w: number }> = {};
  LINE_ITEM_SPECS.forEach((spec, c) => {
    const longest = maxCharLenInColumn(
      line_items,
      (item) => {
        const raw = spec.get(item, invoiceNumberById);
        if (raw == null) return "";
        return typeof raw === "number" ? raw.toFixed(2) : String(raw);
      },
      spec.header.length,
    );
    columnData[c] = { w: widthForLongest(longest) };
  });

  return {
    id,
    name: "Line Items",
    cellData,
    columnData,
    rowCount: Math.max(line_items.length + 1, 20),
    columnCount: LINE_ITEM_SPECS.length,
    defaultRowHeight: 22,
    defaultColumnWidth: 120,
    showGridlines: 1 as const,
    freeze: { startRow: 1, startColumn: 0, xSplit: 0, ySplit: 1 },
    rowHeader: { width: 40 },
    columnHeader: { height: 22 },
    defaultStyle: { fs: 12 },
  };
}
