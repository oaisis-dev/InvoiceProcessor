"use client";

import { useMemo, useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import type {
  PreviewColumn,
  PreviewRow,
  PreviewLineItem,
  PreviewInvoiceMeta,
} from "../use-preview-and-download";
import { TopMenuBar } from "./top-menu-bar";
import { InvoiceSidebar } from "./invoice-sidebar";
import { SpreadsheetGrid } from "@/components/spreadsheet/univer/univer-grid";
import type { SpreadsheetGridHandle } from "@/components/spreadsheet/univer/types";
import type { ExtraSheet } from "@/components/spreadsheet/univer/workbook-data";
import type { UniverAPI } from "@/components/spreadsheet/univer/types";
import { generateClientXlsx, downloadBlob, type ExportMode } from "@/lib/export/generate-client-xlsx";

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

/** Estimate column width from content. */
function estimateWidth(header: string, values: (string | number)[]): number {
  let maxLen = header.length;
  for (const v of values) {
    const len = v != null ? String(v).length : 0;
    if (len > maxLen) maxLen = len;
  }
  return Math.min(Math.max(maxLen * 8 + 24, 60), 300);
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
  onBack,
}: SpreadsheetShellProps) {
  const gridRef = useRef<SpreadsheetGridHandle>(null);
  const [univerAPI, setUniverAPI] = useState<UniverAPI>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Build invoice number lookup for line items
  const invoiceNumberById = useMemo(() => {
    const map = new Map<string, string>();
    for (const inv of invoices) {
      map.set(inv.id, inv.invoice_number ?? inv.id);
    }
    return map;
  }, [invoices]);

  // Transform preview data to 2D array for Univer
  const { gridData, gridColumns } = useMemo(() => {
    // Header row
    const headerRow: (string | number)[] = columns.map((c) => c.display_name);

    // Data rows
    const dataRows: (string | number)[][] = rows.map((row) =>
      row.cells.map((cell) => {
        // Try to preserve numeric values
        if (cell.display === "") return "";
        const num = Number(cell.display);
        if (!Number.isNaN(num) && cell.align === "right") return num;
        return cell.display;
      }),
    );

    const allRows = [headerRow, ...dataRows];

    // Compute column widths
    const colWidths = columns.map((col, colIdx) => ({
      width: estimateWidth(
        col.display_name,
        dataRows.slice(0, 50).map((r) => r[colIdx] ?? ""),
      ),
    }));

    return { gridData: allRows, gridColumns: colWidths };
  }, [columns, rows]);

  // Build Line Items as an ExtraSheet
  const extraSheets = useMemo((): ExtraSheet[] | undefined => {
    if (lineItems.length === 0) return undefined;

    const headerRow: (string | number)[] = LINE_ITEM_SPECS.map((s) => s.header);
    const dataRows: (string | number)[][] = lineItems.map((item) =>
      LINE_ITEM_SPECS.map((spec) => {
        const val = spec.get(item, invoiceNumberById);
        return val ?? "";
      }),
    );

    const allRows = [headerRow, ...dataRows];

    const colWidths = LINE_ITEM_SPECS.map((spec, colIdx) => ({
      width: estimateWidth(
        spec.header,
        dataRows.slice(0, 50).map((r) => r[colIdx] ?? ""),
      ),
    }));

    return [{ name: "Line Items", data: allRows, columns: colWidths }];
  }, [lineItems, invoiceNumberById]);

  // Callbacks
  const handleDataChange = useCallback(() => {
    // Future: track dirty state for save
  }, []);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handleSelectionChange = useCallback(
    (_col: number, _row: number, _rawValue: string) => {
      // Univer handles formula bar internally
    },
    [],
  );

  const handleApiReady = useCallback((api: UniverAPI) => {
    setUniverAPI(api);
  }, []);

  const handleClientExport = useCallback(
    async (mode: ExportMode) => {
      if (!univerAPI) {
        toast.error("Spreadsheet not ready");
        return;
      }
      try {
        toast.info(mode === "formulas" ? "Exporting formulas..." : "Exporting values...");
        const blob = await generateClientXlsx(univerAPI, mode);
        const today = new Date().toISOString().slice(0, 10);
        downloadBlob(blob, `invoices-${mode}-${today}.xlsx`);
        toast.success("Download started");
      } catch (err) {
        toast.error(`Export failed: ${err instanceof Error ? err.message : "Unknown error"}`);
      }
    },
    [univerAPI],
  );

  return (
    <div className="flex flex-col h-full w-full">
      <TopMenuBar
        title={title}
        univerAPI={univerAPI}
        onDownload={onDownload}
        onExportValues={() => void handleClientExport("values")}
        onExportFormulas={() => void handleClientExport("formulas")}
        onBack={onBack}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
      />
      <div className="flex flex-1 min-h-0">
        {sidebarOpen && (
          <InvoiceSidebar
            invoices={invoices}
            univerAPI={univerAPI}
            onClose={() => setSidebarOpen(false)}
          />
        )}
        <SpreadsheetGrid
          ref={gridRef}
          data={gridData}
          columns={gridColumns}
          columnHeaders={columns.map((c) => c.display_name)}
          minRows={50}
          enabled={true}
          onDataChange={handleDataChange}
          onSelectionChange={handleSelectionChange}
          extraSheets={extraSheets}
          editableSheets="all"
          onApiReady={handleApiReady}
        />
      </div>
    </div>
  );
}
