"use client";

import { useMemo, useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import type {
  PreviewColumn,
  PreviewRow,
  PreviewInvoiceMeta,
} from "../use-preview-and-download";
import { TopMenuBar } from "./top-menu-bar";
import { InvoiceSidebar } from "./invoice-sidebar";
import { SpreadsheetGrid } from "@/components/spreadsheet/univer/univer-grid";
import type { SpreadsheetGridHandle } from "@/components/spreadsheet/univer/types";
import type { UniverAPI } from "@/components/spreadsheet/univer/types";
import { generateClientXlsx, downloadBlob, type ExportMode } from "@/lib/export/generate-client-xlsx";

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
  invoices,
  onDownload,
  onBack,
}: SpreadsheetShellProps) {
  const router = useRouter();
  const gridRef = useRef<SpreadsheetGridHandle>(null);
  const [univerAPI, setUniverAPI] = useState<UniverAPI>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [saving, setSaving] = useState(false);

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

  // Line items are now merged as columns in the main grid — no extra sheet
  const extraSheets = undefined;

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

  const handleSaveToFiles = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const ids = invoices.map((inv) => inv.id);
      const res = await fetch("/api/invoices/mark-exported", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      if (res.ok) {
        // Stable id dedupes if this handler somehow fires twice (e.g.,
        // double-clicks before `saving` flips, or strict-mode re-invoke).
        toast.success("Saved to Excel Files", { id: "save-to-excel-files" });
      } else {
        const body = await res.json().catch(() => null);
        toast.error(body?.error?.message ?? "Failed to save", {
          id: "save-to-excel-files",
        });
      }
    } catch {
      toast.error("Failed to save", { id: "save-to-excel-files" });
    } finally {
      setSaving(false);
    }
  }, [invoices, saving, router]);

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
        onSaveToFiles={() => void handleSaveToFiles()}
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
