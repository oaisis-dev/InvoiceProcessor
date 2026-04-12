/**
 * Pure transform from a PreviewResponse payload into a Univer IWorkbookData
 * snapshot. No Univer runtime imports — type-only — so this module stays
 * out of the main bundle and is trivially unit-testable in jsdom.
 *
 * Consumed by univer-mount.tsx, which hands the result straight to
 * univerAPI.createWorkbook().
 */

import type { IWorkbookData } from "@univerjs/presets";

// ---------------------------------------------------------------------------
// Wire types — kept in sync with the preview branch of
// /api/invoices/export-selected/route.ts. Duplicated here rather than
// imported from fallback-table-preview so the transform module stays
// framework-free.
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
// Univer style / enum numeric constants
//
// We deliberately use raw numeric literals rather than importing the runtime
// enums from @univerjs/core — that would pull the sheets engine into the
// main bundle. These values are stable across Univer 0.x.
// ---------------------------------------------------------------------------

/** HorizontalAlign.LEFT */
const ALIGN_LEFT = 1;
/** HorizontalAlign.RIGHT */
const ALIGN_RIGHT = 3;
/** BooleanNumber.TRUE */
const BOOL_TRUE = 1;
/** BorderStyleTypes.THIN */
const BORDER_THIN = 1;

const CURRENCY_FORMAT = '$#,##0.00';
const DATE_FORMAT = 'yyyy-mm-dd';
const NUMBER_FORMAT = '#,##0.00';

const HEADER_FILL_RGB = '#F1F3F4';
const HEADER_BORDER_RGB = '#D1D5DB';

const DEFAULT_FONT_FAMILY = 'Arial';
const DEFAULT_FONT_SIZE = 12;

// Column-width sizing (pixels).
const COL_MIN_PX = 60;
const COL_MAX_PX = 240;
const COL_PX_PER_CHAR = 7;
const COL_PAD_PX = 16;

// ---------------------------------------------------------------------------
// Line-item column schema. Order is LOCKED to match generate-selected-xlsx.ts
// (sheet "Line Items"): Invoice # + 11 columns. Size at visible index 4
// within the 12-column sheet (i.e. array index 4 below = sheet column 4,
// 0-indexed).
// ---------------------------------------------------------------------------

export const LINE_ITEM_COLUMN_ORDER = [
  'Invoice #',
  'Item Code',
  'Description',
  'Qty',
  'Size',
  'Unit',
  'Unit Price',
  'Extended Price',
  'Tax',
  'Category',
  'Account',
  'Sub Account',
] as const;

interface LineItemSpec {
  header: string;
  // Function so we can resolve "Invoice #" against a side table.
  get: (
    item: PreviewLineItem,
    invoiceNumberById: Map<string, string>,
  ) => string | number | null;
  numFmt?: string;
  align?: typeof ALIGN_RIGHT;
}

const LINE_ITEM_SPECS: LineItemSpec[] = [
  {
    header: 'Invoice #',
    get: (item, map) => map.get(item.invoice_id) ?? item.invoice_id,
  },
  { header: 'Item Code', get: (i) => i.item_code },
  { header: 'Description', get: (i) => i.description },
  {
    header: 'Qty',
    get: (i) => i.quantity,
    numFmt: NUMBER_FORMAT,
    align: ALIGN_RIGHT,
  },
  { header: 'Size', get: (i) => i.size },
  { header: 'Unit', get: (i) => i.unit },
  {
    header: 'Unit Price',
    get: (i) => i.unit_price,
    numFmt: CURRENCY_FORMAT,
    align: ALIGN_RIGHT,
  },
  {
    header: 'Extended Price',
    get: (i) => i.extended_price,
    numFmt: CURRENCY_FORMAT,
    align: ALIGN_RIGHT,
  },
  {
    header: 'Tax',
    get: (i) => i.tax_amount,
    numFmt: CURRENCY_FORMAT,
    align: ALIGN_RIGHT,
  },
  { header: 'Category', get: (i) => i.category },
  {
    header: 'Account',
    get: (i) => i.account,
    numFmt: NUMBER_FORMAT,
    align: ALIGN_RIGHT,
  },
  {
    header: 'Sub Account',
    get: (i) => i.sub_account,
    numFmt: NUMBER_FORMAT,
    align: ALIGN_RIGHT,
  },
];

// ---------------------------------------------------------------------------
// Style builders
// ---------------------------------------------------------------------------

interface IStyleLite {
  ff?: string;
  fs?: number;
  bl?: number;
  bg?: { rgb: string };
  bd?: {
    b?: { s: number; cl: { rgb: string } };
  };
  ht?: number;
  n?: { pattern: string };
}

const HEADER_STYLE: IStyleLite = {
  bl: BOOL_TRUE,
  bg: { rgb: HEADER_FILL_RGB },
  bd: { b: { s: BORDER_THIN, cl: { rgb: HEADER_BORDER_RGB } } },
};

function styleForCell(
  valueTypeCode: string,
  explicitAlign: 'right' | null,
): IStyleLite {
  const isCurrency = valueTypeCode === 'currency_amount';
  const isNumber = valueTypeCode === 'number';
  const isDate = valueTypeCode === 'date';

  const style: IStyleLite = {};
  if (isCurrency) {
    style.n = { pattern: CURRENCY_FORMAT };
    style.ht = ALIGN_RIGHT;
    return style;
  }
  if (isNumber) {
    style.n = { pattern: NUMBER_FORMAT };
    style.ht = ALIGN_RIGHT;
    return style;
  }
  if (isDate) {
    style.n = { pattern: DATE_FORMAT };
    // Dates read more naturally left-aligned; defer to explicitAlign.
    style.ht = explicitAlign === 'right' ? ALIGN_RIGHT : ALIGN_LEFT;
    return style;
  }
  // Text — no numFmt, left alignment.
  style.ht = ALIGN_LEFT;
  return style;
}

// ---------------------------------------------------------------------------
// Column width auto-sizing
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
  const styles: Record<string, IStyleLite> = {};
  const sheetOrder: string[] = [];
  // IWorkbookData.sheets is a dictionary; we assemble it piecemeal.
  const sheets: IWorkbookData['sheets'] = {};

  // ---- Sheet 1: Invoices ----
  const invoicesSheetId = 'invoices-sheet';
  sheets[invoicesSheetId] = buildInvoicesSheet(
    invoicesSheetId,
    preview,
    styles,
  );
  sheetOrder.push(invoicesSheetId);

  // ---- Sheet 2: Line Items (only if non-empty) ----
  if (preview.line_items.length > 0) {
    const lineItemsSheetId = 'line-items-sheet';
    sheets[lineItemsSheetId] = buildLineItemsSheet(
      lineItemsSheetId,
      preview,
      styles,
    );
    sheetOrder.push(lineItemsSheetId);
  }

  return {
    id: 'invoice-export-workbook',
    name: 'Invoice Export',
    appVersion: '0.20.0',
    // LocaleType.EN_US from @univerjs/core — numeric-free string enum
    // whose value is "enUS". Hardcoded here so this module stays type-only.
    locale: 'enUS' as IWorkbookData['locale'],
    sheetOrder,
    sheets,
    styles,
    resources: [],
  };
}

// ---------------------------------------------------------------------------
// Sheet 1 — Invoices
// ---------------------------------------------------------------------------

function buildInvoicesSheet(
  id: string,
  preview: PreviewResponse,
  styles: Record<string, IStyleLite>,
): IWorkbookData['sheets'][string] {
  const { columns, rows } = preview;
  const columnCount = Math.max(columns.length, 1);
  const rowCount = Math.max(rows.length + 1, 20);

  // Register header style once.
  const HEADER_STYLE_ID = 'style-header';
  styles[HEADER_STYLE_ID] = HEADER_STYLE;

  // Register a style per column's value type (or re-use).
  const cellStyleIdByCol: string[] = columns.map((col, idx) => {
    const id = `style-invoice-col-${idx}`;
    styles[id] = styleForCell(col.value_type_code, null);
    return id;
  });

  // cellData[row][col] = { v, s }
  const cellData: Record<number, Record<number, { v?: string | number; s?: string }>> =
    {};

  // Header row (row 0)
  const headerRow: Record<number, { v: string; s: string }> = {};
  columns.forEach((col, c) => {
    headerRow[c] = { v: col.display_name, s: HEADER_STYLE_ID };
  });
  cellData[0] = headerRow;

  // Data rows
  rows.forEach((row, rIdx) => {
    const r = rIdx + 1;
    const rowCells: Record<number, { v?: string | number; s?: string }> = {};
    row.cells.forEach((cell, c) => {
      if (cell.display === '' || cell.display == null) {
        rowCells[c] = { s: cellStyleIdByCol[c] };
      } else {
        // Preview payload only carries pre-formatted display strings;
        // we write them as-is so the grid shows identical text to the
        // fallback HTML table. The downloaded xlsx is generated server
        // side from real values, so we don't need to coerce types here.
        rowCells[c] = { v: cell.display, s: cellStyleIdByCol[c] };
      }
    });
    cellData[r] = rowCells;
  });

  // Column widths — auto from longest display string.
  const columnData: Record<number, { w: number }> = {};
  columns.forEach((col, c) => {
    const longest = maxCharLenInColumn(
      rows,
      (row) => row.cells[c]?.display ?? '',
      col.display_name.length,
    );
    columnData[c] = { w: widthForLongest(longest) };
  });

  return {
    id,
    name: 'Invoices',
    tabColor: '',
    hidden: 0,
    freeze: { xSplit: 0, ySplit: 1, startRow: 1, startColumn: 0 },
    rowCount,
    columnCount,
    zoomRatio: 1,
    scrollTop: 0,
    scrollLeft: 0,
    defaultColumnWidth: 120,
    defaultRowHeight: 22,
    mergeData: [],
    cellData,
    rowData: {},
    columnData,
    rowHeader: { width: 40 },
    columnHeader: { height: 22 },
    showGridlines: BOOL_TRUE,
    rightToLeft: 0,
    defaultStyle: { ff: DEFAULT_FONT_FAMILY, fs: DEFAULT_FONT_SIZE },
  };
}

// ---------------------------------------------------------------------------
// Sheet 2 — Line Items
// ---------------------------------------------------------------------------

function buildLineItemsSheet(
  id: string,
  preview: PreviewResponse,
  styles: Record<string, IStyleLite>,
): IWorkbookData['sheets'][string] {
  const { line_items, invoices } = preview;

  // id → display invoice number map for the "Invoice #" column.
  const invoiceNumberById = new Map<string, string>();
  for (const inv of invoices) {
    invoiceNumberById.set(inv.id, inv.invoice_number ?? inv.id);
  }

  // Register header + per-column styles.
  const HEADER_STYLE_ID = 'style-li-header';
  styles[HEADER_STYLE_ID] = HEADER_STYLE;

  const cellStyleIdByCol: string[] = LINE_ITEM_SPECS.map((spec, idx) => {
    const id = `style-li-col-${idx}`;
    const style: IStyleLite = {};
    if (spec.numFmt) style.n = { pattern: spec.numFmt };
    style.ht = spec.align === ALIGN_RIGHT ? ALIGN_RIGHT : ALIGN_LEFT;
    styles[id] = style;
    return id;
  });

  // Header row
  const cellData: Record<number, Record<number, { v?: string | number; s?: string }>> =
    {};
  const headerRow: Record<number, { v: string; s: string }> = {};
  LINE_ITEM_SPECS.forEach((spec, c) => {
    headerRow[c] = { v: spec.header, s: HEADER_STYLE_ID };
  });
  cellData[0] = headerRow;

  // Data rows
  line_items.forEach((item, rIdx) => {
    const r = rIdx + 1;
    const rowCells: Record<number, { v?: string | number; s?: string }> = {};
    LINE_ITEM_SPECS.forEach((spec, c) => {
      const raw = spec.get(item, invoiceNumberById);
      const styleId = cellStyleIdByCol[c];
      if (raw == null || raw === '') {
        rowCells[c] = { s: styleId };
      } else {
        rowCells[c] = { v: raw, s: styleId };
      }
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
        if (raw == null) return '';
        return typeof raw === 'number' ? raw.toFixed(2) : String(raw);
      },
      spec.header.length,
    );
    columnData[c] = { w: widthForLongest(longest) };
  });

  return {
    id,
    name: 'Line Items',
    tabColor: '',
    hidden: 0,
    freeze: { xSplit: 0, ySplit: 1, startRow: 1, startColumn: 0 },
    rowCount: Math.max(line_items.length + 1, 20),
    columnCount: LINE_ITEM_SPECS.length,
    zoomRatio: 1,
    scrollTop: 0,
    scrollLeft: 0,
    defaultColumnWidth: 120,
    defaultRowHeight: 22,
    mergeData: [],
    cellData,
    rowData: {},
    columnData,
    rowHeader: { width: 40 },
    columnHeader: { height: 22 },
    showGridlines: BOOL_TRUE,
    rightToLeft: 0,
    defaultStyle: { ff: DEFAULT_FONT_FAMILY, fs: DEFAULT_FONT_SIZE },
  };
}
