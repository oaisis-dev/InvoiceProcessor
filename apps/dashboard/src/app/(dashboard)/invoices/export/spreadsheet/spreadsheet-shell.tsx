"use client";

import { useMemo, useState, useCallback } from "react";
import type {
  PreviewColumn,
  PreviewRow,
  PreviewLineItem,
  PreviewInvoiceMeta,
} from "../use-preview-and-download";
import { TopMenuBar } from "./top-menu-bar";
import { SheetTabsBar, type SheetName } from "./sheet-tabs-bar";
import { SpreadsheetToolbar } from "./spreadsheet-toolbar";
import { FormulaBar } from "./formula-bar";
import { SpreadsheetGrid } from "./spreadsheet-grid";

// ---------------------------------------------------------------------------
// Line-item column schema — matches generate-selected-xlsx.ts ordering
// ---------------------------------------------------------------------------

const LINE_ITEM_SPECS: {
  header: string;
  get: (
    item: PreviewLineItem,
    invoiceNumberById: Map<string, string>,
  ) => string | number | null;
  valueType: string;
}[] = [
  {
    header: "Invoice #",
    get: (item, map) => map.get(item.invoice_id) ?? item.invoice_id,
    valueType: "text",
  },
  { header: "Item Code", get: (i) => i.item_code, valueType: "text" },
  { header: "Description", get: (i) => i.description, valueType: "text" },
  { header: "Qty", get: (i) => i.quantity, valueType: "number" },
  { header: "Size", get: (i) => i.size, valueType: "text" },
  { header: "Unit", get: (i) => i.unit, valueType: "text" },
  {
    header: "Unit Price",
    get: (i) => i.unit_price,
    valueType: "currency_amount",
  },
  {
    header: "Extended Price",
    get: (i) => i.extended_price,
    valueType: "currency_amount",
  },
  { header: "Tax", get: (i) => i.tax_amount, valueType: "currency_amount" },
  { header: "Category", get: (i) => i.category, valueType: "text" },
  { header: "Account", get: (i) => i.account, valueType: "number" },
  { header: "Sub Account", get: (i) => i.sub_account, valueType: "number" },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function colToLetter(col: number): string {
  let s = "";
  let n = col;
  while (n >= 0) {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface SpreadsheetShellProps {
  title: string;
  columns: PreviewColumn[];
  rows: PreviewRow[];
  lineItems: PreviewLineItem[];
  invoices: PreviewInvoiceMeta[];
  onDownload: () => void;
  onBack: () => void;
}

// ---------------------------------------------------------------------------
// Shell component
// ---------------------------------------------------------------------------

export function SpreadsheetShell({
  title,
  columns,
  rows,
  lineItems,
  invoices,
  onDownload,
}: SpreadsheetShellProps) {
  const [activeSheet, setActiveSheet] = useState<SheetName>("invoices");
  const [activeCell, setActiveCell] = useState({ col: 0, row: 0 });

  // Build sheet tabs list
  const sheets = useMemo(() => {
    const list: { id: SheetName; label: string }[] = [
      { id: "invoices", label: "Invoices" },
    ];
    if (lineItems.length > 0) {
      list.push({ id: "lineItems", label: "Line Items" });
    }
    return list;
  }, [lineItems.length]);

  // Build line-items grid data
  const invoiceNumberById = useMemo(() => {
    const map = new Map<string, string>();
    for (const inv of invoices) {
      map.set(inv.id, inv.invoice_number ?? inv.id);
    }
    return map;
  }, [invoices]);

  const lineItemColumns = useMemo(
    () =>
      LINE_ITEM_SPECS.map((spec) => ({
        field_key: spec.header.toLowerCase().replace(/\s+/g, "_"),
        display_name: spec.header,
        value_type_code: spec.valueType,
      })),
    [],
  );

  const lineItemRows = useMemo(
    () =>
      lineItems.map((item) => ({
        cells: LINE_ITEM_SPECS.map((spec) => {
          const raw = spec.get(item, invoiceNumberById);
          const display =
            raw == null || raw === ""
              ? ""
              : typeof raw === "number"
                ? raw.toString()
                : String(raw);
          const align: "right" | null =
            spec.valueType === "currency_amount" || spec.valueType === "number"
              ? "right"
              : null;
          return { display, align };
        }),
      })),
    [lineItems, invoiceNumberById],
  );

  // Current grid data based on active sheet
  const gridColumns =
    activeSheet === "invoices" ? columns : lineItemColumns;
  const gridRows = activeSheet === "invoices" ? rows : lineItemRows;

  // Reset active cell when switching sheets
  const handleSheetChange = useCallback((sheet: SheetName) => {
    setActiveSheet(sheet);
    setActiveCell({ col: 0, row: 0 });
  }, []);

  // Compute formula bar values
  const cellRef = `${colToLetter(activeCell.col)}${activeCell.row + 1}`;
  const activeCellValue = useMemo(() => {
    if (activeCell.row === 0) {
      // Header row
      return gridColumns[activeCell.col]?.display_name ?? "";
    }
    const dataIdx = activeCell.row - 1;
    if (dataIdx < 0 || dataIdx >= gridRows.length) return "";
    const cell = gridRows[dataIdx]?.cells[activeCell.col];
    if (!cell || cell.display === "") return "";
    return cell.display;
  }, [activeCell, gridColumns, gridRows]);

  return (
    <div className="flex flex-col" style={{ height: "calc(100vh - 70px)" }}>
      <TopMenuBar title={title} />
      <SheetTabsBar
        activeSheet={activeSheet}
        onSheetChange={handleSheetChange}
        sheets={sheets}
      />
      <SpreadsheetToolbar onDownload={onDownload} />
      <FormulaBar cellRef={cellRef} cellValue={activeCellValue} />
      <SpreadsheetGrid
        columns={gridColumns}
        rows={gridRows}
        activeCell={activeCell}
        onCellClick={setActiveCell}
      />
    </div>
  );
}
