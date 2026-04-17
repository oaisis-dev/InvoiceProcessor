// ---------------------------------------------------------------------------
// 2D array ↔ Univer workbook data conversion
// ---------------------------------------------------------------------------

import type { UniverAPI, UniverSheet } from "./types";

type CellData = Record<number, Record<number, { v: string | number }>>;
type ColumnData = Record<number, { w: number }>;

let workbookSeq = 0;

export interface ExtraSheet {
  name: string;
  data: (string | number)[][];
  columns: { width: number }[];
}

function buildCellData(data: (string | number)[][]): CellData {
  const cellData: CellData = {};
  for (let r = 0; r < data.length; r++) {
    cellData[r] = {};
    for (let c = 0; c < data[r].length; c++) {
      const val = data[r][c];
      if (val !== "" && val != null) {
        cellData[r][c] = { v: val };
      }
    }
  }
  return cellData;
}

function buildColumnData(columns: { width: number }[]): ColumnData {
  const columnData: ColumnData = {};
  for (let c = 0; c < columns.length; c++) {
    columnData[c] = { w: columns[c].width };
  }
  return columnData;
}

/** Convert a 2D data array + column config into Univer's IWorkbookData shape. */
export function toWorkbookData(
  data: (string | number)[][],
  columns: { width: number }[],
  minRows: number,
  extraSheets?: ExtraSheet[],
) {
  const seq = ++workbookSeq;
  const itemsId = `items-${seq}`;

  const sheetOrder = [itemsId];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sheets: Record<string, any> = {
    [itemsId]: {
      id: itemsId,
      name: "Items",
      cellData: buildCellData(data),
      columnData: buildColumnData(columns),
      rowCount: Math.max(data.length, minRows, 1000),
      columnCount: Math.max(columns.length, 200),
      defaultRowHeight: 21,
      defaultColumnWidth: 100,
      showGridlines: 1 as const,
      freeze: { startRow: 1, startColumn: 0, xSplit: 0, ySplit: 1 },
      rowHeader: { width: 40 },
      columnHeader: { height: 20 },
      defaultStyle: { fs: 10 },
    },
  };

  if (extraSheets) {
    for (const extra of extraSheets) {
      const id = `${extra.name.toLowerCase().replace(/\s+/g, "-")}-${seq}`;
      sheetOrder.push(id);
      sheets[id] = {
        id,
        name: extra.name,
        cellData: buildCellData(extra.data),
        columnData: buildColumnData(extra.columns),
        rowCount: Math.max(extra.data.length, 1000),
        columnCount: Math.max(extra.columns.length, 52),
        defaultRowHeight: 21,
        defaultColumnWidth: 120,
        showGridlines: 1 as const,
        freeze: { startRow: 1, startColumn: 0, xSplit: 0, ySplit: 1 },
        rowHeader: { width: 40 },
        columnHeader: { height: 20 },
        defaultStyle: { fs: 10 },
      };
    }
  }

  return {
    id: `invoice-workbook-${seq}`,
    name: "Invoice",
    sheetOrder,
    sheets,
  };
}

/**
 * Dispose the current workbook and create a new one with fresh data.
 * Returns true if a replacement was performed.
 */
export function replaceWorkbook(
  api: UniverAPI,
  data: (string | number)[][],
  columns: { width: number }[],
  minRows: number,
  extraSheets?: ExtraSheet[],
): boolean {
  const wb = api.getActiveWorkbook();
  if (wb) {
    api.disposeUnit(wb.getId());
  }
  api.createWorkbook(toWorkbookData(data, columns, minRows, extraSheets));
  return true;
}

/** Read all grid values as a 2D array with nulls replaced by empty strings. */
export function readGridData(sheet: UniverSheet): unknown[][] {
  const rowCount = sheet.getSheet().getRowCount();
  const colCount = sheet.getSheet().getColumnCount();
  const values = sheet.getRange(0, 0, rowCount, colCount).getValues() ?? [];
  return values.map((row: (string | number | boolean | null)[]) =>
    row.map((v: string | number | boolean | null) => (v != null ? v : "")),
  );
}
