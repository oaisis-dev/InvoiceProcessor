"use client";

import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { InvoiceActionsBar } from "@/components/invoice-actions-bar";
import { InvoiceProcessingState } from "@/components/invoice-processing-state";
import { NonInvoiceBanner } from "@/components/non-invoice-banner";
import { DuplicateWarningBanner } from "@/components/duplicate-warning-banner";
import { ValidationErrorsBanner } from "@/components/validation-errors-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { useInvoicePolling } from "@/hooks/use-invoice-polling";
import { isNonTerminalStatus, formatStatusLabel, statusToVariant } from "@/lib/invoice-status";
import { computeMismatchDetails, parseInvoiceCharges } from "@/lib/mismatch";
import { updateInvoice, saveReviewCorrections } from "@/lib/api-client";
import { formatCurrency, formatDate } from "@/lib/format";
import {
  Loader2, Save, Undo2, Redo2, RotateCcw,
  AlertTriangle,
} from "lucide-react";
import type { Invoice, InvoiceWithLineItems, InvoiceLineItem } from "@/types/database";
import type { WorksheetInstance } from "jspreadsheet-ce";
// CSS imported dynamically in useEffect after jspreadsheet CSS to ensure correct cascade order

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface InvoiceSpreadsheetViewProps {
  invoice: InvoiceWithLineItems;
  documentUrl: string | null;
}

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseNum(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}

/** Convert InvoiceWithLineItems → jspreadsheet row data. Row 1 = column labels, Row 2+ = data */
function toSpreadsheetData(invoice: InvoiceWithLineItems): (string | number)[][] {
  const v = (val: string | number | null | undefined): string | number => val ?? "";
  const dataRows = invoice.line_items.length === 0
    ? [[
        v(invoice.vendor_name), v(invoice.invoice_number), v(invoice.invoice_date),
        "", "", "", "", "", "",
      ]]
    : invoice.line_items.map((item) => [
        v(invoice.vendor_name),
        v(invoice.invoice_number),
        v(invoice.invoice_date),
        v(item.description),
        v(item.quantity),
        v(item.extended_price),
        v(item.tax_amount),
        v(item.category),
        v(item.account),
      ]);
  return [COLUMN_HEADERS, ...dataRows];
}

/** Read jspreadsheet data → { invoiceUpdates, lineItems } */
function fromSpreadsheetData(
  data: unknown[][],
  invoiceId: string,
  existingItems: InvoiceLineItem[],
): { invoiceUpdates: Partial<Invoice>; lineItems: InvoiceLineItem[] } {
  // Skip row 0 (column headers), invoice-level fields from first data row (row 1)
  const dataRows = data.slice(1);
  const invoiceUpdates: Partial<Invoice> = {
    vendor_name: (dataRows[0]?.[0] as string) || null,
    invoice_number: (dataRows[0]?.[1] as string) || null,
    invoice_date: (dataRows[0]?.[2] as string) || null,
  };

  // Map rows back to line items, preserving existing item mapping by original index.
  // Empty rows get null'd out and filtered after mapping to keep indices aligned.
  const lineItems: InvoiceLineItem[] = dataRows
    .map((row, i) => {
      const hasLineData = row.some((cell, colIdx) => colIdx >= 3 && cell != null && cell !== "");
      if (!hasLineData) return null;
      const existing = existingItems[i];
      return {
        id: existing?.id ?? `new-${Date.now()}-${i}`,
        invoice_id: invoiceId,
        sort_order: i + 1,
        quantity: parseNum(row[4]),
        size: existing?.size ?? null,
        unit: existing?.unit ?? null,
        description: (row[3] as string) || null,
        item_code: existing?.item_code ?? null,
        unit_price: existing?.unit_price ?? null,
        extended_price: parseNum(row[5]),
        tax_amount: parseNum(row[6]),
        category: (row[7] as string) || null,
        account: parseNum(row[8]),
        sub_account: existing?.sub_account ?? null,
        extra: existing?.extra ?? {},
        created_at: existing?.created_at ?? new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    })
    .filter((item): item is InvoiceLineItem => item !== null)
    .map((item, i) => ({ ...item, sort_order: i + 1 })); // Renumber after filter

  return { invoiceUpdates, lineItems };
}

// Column config for jspreadsheet (no title — lets A/B/C headers show)
// All columns are "text" type to avoid mask corruption on the header label row.
// Numeric formatting is handled by toSpreadsheetData instead.
const COLUMN_CONFIG: import("jspreadsheet-ce").Column[] = [
  { width: 140 },
  { width: 120 },
  { width: 110 },
  { width: 300 },
  { width: 100 },
  { width: 120 },
  { width: 90 },
  { width: 130 },
  { width: 80 },
];

// Column labels as first row of data (row 1), A/B/C headers stay on top
const COLUMN_HEADERS = [
  "Vendor Name", "Invoice Number", "Invoice Date", "Item Description",
  "Item Quantity", "Item Amount ($)", "Tax ($)", "Category", "Account",
];

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function InvoiceSpreadsheetView({
  invoice: initialInvoice,
  documentUrl,
}: InvoiceSpreadsheetViewProps) {
  const router = useRouter();
  const [invoice, setInvoice] = useState<InvoiceWithLineItems>(initialInvoice);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [activeCell, setActiveCell] = useState({ col: 0, row: 0, value: "" });
  const [activeSheet, setActiveSheet] = useState<"data" | "summary" | "categories">("data");

  const baselineRef = useRef(initialInvoice);
  const invoiceRef = useRef(invoice);
  useEffect(() => { invoiceRef.current = invoice; }, [invoice]);

  const MAX_UNDO = 50;
  const [undoStack, setUndoStack] = useState<InvoiceWithLineItems[]>([]);
  const [redoStack, setRedoStack] = useState<InvoiceWithLineItems[]>([]);
  // jspreadsheet refs
  const containerRef = useRef<HTMLDivElement>(null);
  const worksheetsRef = useRef<WorksheetInstance[] | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const jssModuleRef = useRef<any>(null);
  const suppressRef = useRef(false);

  // Helper to get the active worksheet instance
  const getWorksheet = (): WorksheetInstance | null =>
    worksheetsRef.current?.[0] ?? null;

  // Polling
  const pollingState = useInvoicePolling(
    invoice.id,
    invoice.status,
    invoice.progress,
    invoice.processing_stage,
    invoice.error_message,
    () => router.refresh()
  );

  const isProcessing =
    isNonTerminalStatus(pollingState.status) || pollingState.status === "failed";

  // ---------------------------------------------------------------------------
  // Spreadsheet ↔ state sync
  // ---------------------------------------------------------------------------

  // Debounce sync to avoid pushing an undo entry on every keystroke.
  // jspreadsheet fires onafterchanges per character — we batch into one entry.
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const preEditSnapshotRef = useRef<InvoiceWithLineItems | null>(null);

  const syncFromSpreadsheet = useCallback(() => {
    const ws = getWorksheet();
    if (suppressRef.current || !ws) return;

    // Capture the pre-edit state for undo (only once per edit burst)
    if (!preEditSnapshotRef.current) {
      preEditSnapshotRef.current = invoiceRef.current;
    }

    // Clear previous debounce
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);

    // Debounce: apply the change after 300ms of no further edits
    syncTimerRef.current = setTimeout(() => {
      const wsNow = getWorksheet();
      if (!wsNow) return;
      const data = wsNow.getData() as unknown[][];
      const { invoiceUpdates, lineItems } = fromSpreadsheetData(
        data, invoice.id, invoiceRef.current.line_items
      );

      const snapshot = preEditSnapshotRef.current;
      preEditSnapshotRef.current = null;

      setInvoice((prev) => {
        if (snapshot) {
          setUndoStack((stack) => [...stack, snapshot].slice(-MAX_UNDO));
          setRedoStack([]);
        }
        setSaveState("dirty");
        setSaveError(null);
        return { ...prev, ...invoiceUpdates, line_items: lineItems };
      });
    }, 300);
  }, [invoice.id]);

  // Mount jspreadsheet
  useEffect(() => {
    if (!containerRef.current || worksheetsRef.current || isProcessing) return;
    let mounted = true;

    (async () => {
      const jssModule = (await import("jspreadsheet-ce")).default;
      jssModuleRef.current = jssModule;
      // CSS imports — safe to call multiple times, webpack deduplicates
      await import("jspreadsheet-ce/dist/jspreadsheet.css" as string);
      await import("jsuites/dist/jsuites.css" as string);

      if (!mounted || !containerRef.current) return;

      // Inject overrides AFTER jspreadsheet CSS is loaded (cascade order matters)
      if (!document.getElementById("jss-overrides")) {
        const style = document.createElement("style");
        style.id = "jss-overrides";
        style.textContent = `
          .invoice-spreadsheet .jss_worksheet > tbody > tr > td { font-size: 12px !important; font-family: Arial, sans-serif !important; height: 21px !important; line-height: 21px !important; padding: 1px 4px !important; }
          .invoice-spreadsheet .jss_worksheet > thead > tr > td { font-size: 10px !important; height: 20px !important; line-height: 20px !important; padding: 2px 8px !important; color: #636363 !important; background: #f8f9fa !important; }
          .invoice-spreadsheet .jss_worksheet > tbody > tr > td:first-child { font-size: 10px !important; color: #636363 !important; background: #f8f9fa !important; }
          .invoice-spreadsheet .jss_editor, .invoice-spreadsheet .jss_worksheet td > input { font-size: 12px !important; font-family: Arial, sans-serif !important; }
        `;
        document.head.appendChild(style);
      }

      const result = jssModule(containerRef.current, {
        about: false,
        tabs: false,
        parseFormulas: true,
        autoCasting: true,
        // Prevent editing the header row (row 0) — return original value to cancel
        onbeforechange: (instance: WorksheetInstance, _cell: HTMLTableCellElement, colIndex: string | number, rowIndex: string | number, newValue: import("jspreadsheet-ce").CellValue) => {
          if (Number(rowIndex) === 0) {
            return instance.getValueFromCoords(Number(colIndex), 0, false) ?? "";
          }
          return newValue;
        },
        // Prevent deleting or inserting before the header row
        onbeforedeleterow: (_instance: WorksheetInstance, removedRows: number[]) => {
          if (removedRows.includes(0)) return false;
          return undefined;
        },
        onbeforeinsertrow: (_instance: WorksheetInstance, rows: { row: number }[]) => {
          if (rows.some((r) => r.row === 0)) return false;
          return undefined;
        },
        onafterchanges: () => syncFromSpreadsheet(),
        oninsertrow: () => {
          requestAnimationFrame(() => syncFromSpreadsheet());
        },
        ondeleterow: () => {
          requestAnimationFrame(() => syncFromSpreadsheet());
        },
        onmoverow: () => {
          requestAnimationFrame(() => syncFromSpreadsheet());
        },
        onpaste: () => {
          requestAnimationFrame(() => syncFromSpreadsheet());
        },
        onsort: (instance: WorksheetInstance) => {
          // Built-in sort may displace the header row — move it back to row 0
          const data = instance.getData() as string[][];
          for (let r = 0; r < data.length; r++) {
            if (data[r][0] === COLUMN_HEADERS[0]) {
              if (r !== 0) {
                instance.moveRow(r, 0);
              }
              break;
            }
          }
          requestAnimationFrame(() => syncFromSpreadsheet());
        },
        onselection: (
          worksheetInstance: WorksheetInstance,
          x1: number | string, y1: number | string,
        ) => {
          const col = Number(x1);
          const row = Number(y1);
          // Get raw value (formula text like "=A1*B1", not computed result)
          const value = worksheetInstance?.getValueFromCoords?.(col, row, false);
          setActiveCell({ col, row, value: value != null ? String(value) : "" });
        },
        // Custom context menu — only row insert/delete, no copy/paste/save
        contextMenu: (_instance: WorksheetInstance, _colIndex: string | number | null, _rowIndex: string | number | null, _event: PointerEvent, items: import("jspreadsheet-ce").ContextMenuItem[]) => {
          // Filter out unwanted items
          const filtered = items.filter((item) => {
            if (!("title" in item) || !item.title) return true; // keep separators for now
            const t = item.title.toLowerCase();
            if (t.includes("copy") || t.includes("paste") || t.includes("save") || t.includes("about") || t.includes("download") || t.includes("comment")) return false;
            return true;
          });
          // Remove consecutive separators and leading/trailing separators
          const cleaned: typeof filtered = [];
          for (const item of filtered) {
            const isSep = !("title" in item) || !item.title;
            if (isSep && (cleaned.length === 0 || !("title" in cleaned[cleaned.length - 1]!) || !cleaned[cleaned.length - 1]!.title)) continue;
            cleaned.push(item);
          }
          // Remove trailing separator
          while (cleaned.length > 0 && (!("title" in cleaned[cleaned.length - 1]!) || !cleaned[cleaned.length - 1]!.title)) cleaned.pop();
          return cleaned;
        },
        worksheets: [{
          data: toSpreadsheetData(invoice),
          columns: COLUMN_CONFIG,
          minDimensions: [COLUMN_CONFIG.length, Math.max(invoice.line_items.length, 1)],
          allowInsertRow: true,
          allowDeleteRow: true,
          allowInsertColumn: false,
          allowDeleteColumn: false,
          allowRenameColumn: false,
          allowManualInsertRow: false,
          allowManualInsertColumn: false,
          columnDrag: false,
          rowDrag: true,
          columnResize: true,
          columnSorting: true,
          search: false,
          tableOverflow: false,
          defaultColAlign: "left",
        }],
      });
      worksheetsRef.current = result;

      // Make header row (row 1) cells read-only
      const ws = result[0];
      if (ws) {
        for (let col = 0; col < COLUMN_CONFIG.length; col++) {
          const cellName = String.fromCharCode(65 + col) + "1";
          ws.setReadOnly(cellName, true);
        }
      }

    })();

    return () => {
      mounted = false;
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      if (worksheetsRef.current && containerRef.current && jssModuleRef.current) {
        try {
          jssModuleRef.current.destroy(containerRef.current);
        } catch {
          // Ignore cleanup errors
        }
        worksheetsRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isProcessing]);

  // Sync external state changes (undo/redo/reset) into the spreadsheet
  useEffect(() => {
    const ws = getWorksheet();
    if (!ws) return;
    const currentData = JSON.stringify(ws.getData());
    const newData = JSON.stringify(toSpreadsheetData(invoice));
    if (currentData === newData) return;

    suppressRef.current = true;
    ws.setData(toSpreadsheetData(invoice));
    suppressRef.current = false;
  }, [invoice]);

  // ---------------------------------------------------------------------------
  // Undo / Redo / Reset / Save
  // ---------------------------------------------------------------------------

  const canUndo = undoStack.length > 0;
  const canRedo = redoStack.length > 0;

  const handleUndo = useCallback(() => {
    if (!canUndo) return;
    setUndoStack((stack) => {
      const prev = stack[stack.length - 1]!;
      setRedoStack((redo) => [...redo, invoiceRef.current]);
      setInvoice(prev);
      setSaveState("dirty");
      return stack.slice(0, -1);
    });
  }, [canUndo]);

  const handleRedo = useCallback(() => {
    if (!canRedo) return;
    setRedoStack((stack) => {
      const next = stack[stack.length - 1]!;
      setUndoStack((undo) => [...undo, invoiceRef.current]);
      setInvoice(next);
      setSaveState("dirty");
      return stack.slice(0, -1);
    });
  }, [canRedo]);

  const handleReset = useCallback(() => {
    const baseline = baselineRef.current;
    setUndoStack((stack) => [...stack, invoiceRef.current]);
    setRedoStack([]);
    setInvoice(baseline);
    setSaveState("idle");
    setSaveError(null);
  }, []);

  const handleSave = useCallback(async () => {
    if (saveState !== "dirty") return;
    setSaveState("saving");
    setSaveError(null);

    const payload: Partial<Invoice> & { line_items: InvoiceLineItem[] } = {
      vendor_name: invoice.vendor_name,
      invoice_number: invoice.invoice_number,
      invoice_date: invoice.invoice_date,
      total_amount: invoice.total_amount,
      metadata: {
        ...(invoice.metadata ?? {}),
        line_items_edited: true,
      },
      line_items: invoice.line_items,
    };

    try {
      await updateInvoice(invoice.id, payload);
      setSaveState("saved");
      const orig = baselineRef.current; // Capture BEFORE updating baseline
      baselineRef.current = invoice;
      setUndoStack([]);
      setRedoStack([]);
      saveReviewCorrections(invoice.id, {
        vendor_name: invoice.vendor_name ?? null,
        original: {
          line_items: orig.line_items.map((li) => ({
            id: li.id,
            category: li.category,
            description: li.description,
          })),
        },
        corrected: {
          line_items: invoice.line_items.map((li) => ({
            id: li.id,
            category: li.category,
            description: li.description,
          })),
        },
      }).catch(() => {});
    } catch (err) {
      const message = err instanceof Error ? err.message : "Save failed";
      setSaveError(message);
      setSaveState("error");
    }
  }, [invoice, saveState]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        void handleSave();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "z") {
        if (e.shiftKey) {
          e.preventDefault();
          handleRedo();
        } else {
          // Only handle undo if focus is NOT inside the spreadsheet
          // (jspreadsheet handles its own cell-level undo)
          const active = document.activeElement;
          const inGrid = containerRef.current?.contains(active);
          if (!inGrid) {
            e.preventDefault();
            handleUndo();
          }
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleSave, handleUndo, handleRedo]);

  // ---------------------------------------------------------------------------
  // Action handlers (reused from review-client)
  // ---------------------------------------------------------------------------

  const handleApprove = useCallback(() => {
    setInvoice((prev) => ({ ...prev, status: "approved" }));
  }, []);

  const handleExport = useCallback(() => {
    setInvoice((prev) => ({ ...prev, status: "exported" }));
  }, []);

  const handleReject = useCallback(() => {
    setInvoice((prev) => ({ ...prev, status: "cancelled" }));
    router.push("/invoices");
  }, [router]);

  const handleDelete = useCallback(() => {
    router.push("/invoices");
  }, [router]);

  const handleRetry = useCallback(() => {
    setInvoice((prev) => ({
      ...prev,
      status: "queued",
      error_message: null,
      progress: 0,
      line_items: [],
    }));
  }, []);

  const handleDuplicateResolved = useCallback(
    (action: "dismiss" | "confirm_duplicate") => {
      if (action === "confirm_duplicate") {
        setInvoice((prev) => ({ ...prev, status: "cancelled", duplicate_status: "confirmed_duplicate" }));
      } else {
        setInvoice((prev) => ({ ...prev, duplicate_status: "dismissed" }));
      }
    },
    []
  );

  const handleDuplicateCheck = useCallback(() => {}, []);

  // ---------------------------------------------------------------------------
  // Derived state
  // ---------------------------------------------------------------------------

  const liveErrorMessage = useMemo(() => {
    if (!invoice.error_message) return null;
    const errors = invoice.error_message.split(";").map((e) => e.trim()).filter(Boolean);
    const remaining = errors.filter((error) => {
      if (error === "Missing invoice field: number") return !invoice.invoice_number;
      if (error === "Missing invoice field: date") return !invoice.invoice_date;
      if (error === "Missing invoice field: total") return invoice.total_amount == null;
      if (error === "Missing vendor field: name") return !invoice.vendor_name;
      const m = error.match(/^Line item (\d+): missing description$/);
      if (m) { const idx = parseInt(m[1], 10) - 1; return !invoice.line_items[idx]?.description; }
      return true;
    });
    return remaining.length > 0 ? remaining.join("; ") : null;
  }, [invoice.error_message, invoice.invoice_number, invoice.invoice_date, invoice.total_amount, invoice.vendor_name, invoice.line_items]);

  const showNonInvoiceBanner = invoice.is_non_invoice &&
    !(invoice.metadata as Record<string, unknown>)?.non_invoice_override;

  const showDuplicateBanner =
    invoice.duplicate_status === "suspected" && !!invoice.duplicate_group;

  const invoiceCharges = useMemo(() => parseInvoiceCharges(invoice.metadata), [invoice.metadata]);
  const totalMismatch = useMemo(
    () => computeMismatchDetails(invoice.total_amount, invoice.line_items, invoiceCharges),
    [invoice.total_amount, invoice.line_items, invoiceCharges]
  );


  // Formula bar change
  const handleFormulaBarChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setActiveCell((prev) => ({ ...prev, value: e.target.value }));
  }, []);

  const applyFormulaBarValue = useCallback(() => {
    const ws = getWorksheet();
    if (!ws) return;
    // Don't allow editing the header row (row 0)
    if (activeCell.row === 0) return;
    ws.setValueFromCoords(activeCell.col, activeCell.row, activeCell.value);
    // Sync change to parent state
    requestAnimationFrame(() => syncFromSpreadsheet());
  }, [activeCell, syncFromSpreadsheet]);

  const handleFormulaBarKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyFormulaBarValue();
      // Move focus back to spreadsheet
      containerRef.current?.querySelector<HTMLElement>(".jss_worksheet")?.focus();
    } else if (e.key === "Escape") {
      // Revert to the cell's current value
      const ws = getWorksheet();
      if (ws) {
        const value = ws.getValueFromCoords(activeCell.col, activeCell.row, false);
        setActiveCell((prev) => ({ ...prev, value: value != null ? String(value) : "" }));
      }
      containerRef.current?.querySelector<HTMLElement>(".jss_worksheet")?.focus();
    }
  }, [activeCell, applyFormulaBarValue]);

  // Search
  const [searchQuery, setSearchQuery] = useState("");
  const searchHighlightsRef = useRef<HTMLElement[]>([]);

  const handleSearchChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const query = e.target.value;
    setSearchQuery(query);

    // Clear previous highlights
    for (const el of searchHighlightsRef.current) {
      el.style.removeProperty("background-color");
    }
    searchHighlightsRef.current = [];

    if (!query || !containerRef.current) return;

    // Find all matching cells via DOM and highlight them
    const cells = containerRef.current.querySelectorAll<HTMLTableCellElement>(
      ".jss_worksheet > tbody > tr > td"
    );
    let firstMatch: HTMLTableCellElement | undefined;

    cells.forEach((td) => {
      // Skip row number cells (first column)
      if (td.cellIndex === 0) return;
      const text = td.textContent ?? "";
      if (text.toLowerCase().includes(query.toLowerCase())) {
        td.style.backgroundColor = "#fff2cc";
        searchHighlightsRef.current.push(td);
        if (!firstMatch) firstMatch = td as HTMLTableCellElement;
      }
    });

    // Scroll to and select first match
    if (firstMatch) {
      firstMatch.scrollIntoView({ block: "center", inline: "center" });
      const ws = getWorksheet();
      if (ws) {
        const col = (firstMatch as HTMLTableCellElement).cellIndex;
        const row = (firstMatch.parentElement as HTMLTableRowElement).rowIndex - 1; // subtract header row
        ws.updateSelectionFromCoords(col - 1, row, col - 1, row); // cellIndex includes row-number col
        const value = ws.getValueFromCoords(col - 1, row);
        setActiveCell({ col: col - 1, row, value: value != null ? String(value) : "" });
      }
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="flex flex-col gap-3 overflow-hidden h-[calc(100dvh-64px-2rem)] sm:h-[calc(100dvh-64px-3rem)] lg:h-[calc(100dvh-64px-4rem)]">
      {/* Page Header — invoice title + status + action buttons */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-lg font-semibold text-foreground truncate">
            {invoice.invoice_number
              ? `Invoice #${invoice.invoice_number}`
              : invoice.original_filename}
            {invoice.vendor_name && ` - ${invoice.vendor_name}`}
            {invoice.invoice_date && ` - ${formatDate(invoice.invoice_date)}`}
          </h1>
          <StatusBadge variant={statusToVariant(invoice.status)}>
            {formatStatusLabel(invoice.status)}
          </StatusBadge>
          {invoice.duplicate_status === "suspected" && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 shrink-0">
              <AlertTriangle className="size-3" aria-hidden="true" />
              Dup
            </span>
          )}
        </div>
        <InvoiceActionsBar
          invoice={invoice}
          onApprove={handleApprove}
          onExport={handleExport}
          onReject={handleReject}
          onRetry={handleRetry}
          onCheckDuplicate={handleDuplicateCheck}
          onDelete={handleDelete}
          documentUrl={documentUrl}
        />
      </div>

      {/* Banners — between title and card */}
      {!isProcessing && (showNonInvoiceBanner || showDuplicateBanner || liveErrorMessage || totalMismatch) && (
        <div className="flex flex-col gap-2">
          {showDuplicateBanner && invoice.duplicate_group && (
            <DuplicateWarningBanner
              invoiceId={invoice.id}
              duplicateStatus={invoice.duplicate_status}
              duplicateGroup={invoice.duplicate_group}
              onResolved={handleDuplicateResolved}
            />
          )}
          {showNonInvoiceBanner && (
            <NonInvoiceBanner
              invoiceId={invoice.id}
              documentType={
                ((invoice.metadata as Record<string, unknown>)?.document_type as string) ?? "unknown"
              }
              onOverride={() => {
                setInvoice((prev) => ({
                  ...prev,
                  is_non_invoice: false,
                  metadata: { ...prev.metadata, non_invoice_override: true },
                }));
              }}
            />
          )}
          {liveErrorMessage && <ValidationErrorsBanner errorMessage={liveErrorMessage} />}
          {totalMismatch && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Total mismatch: expected {formatCurrency(totalMismatch.expectedTotal)}, computed {formatCurrency(totalMismatch.computedTotal)}
            </div>
          )}
        </div>
      )}

      {/* Card — spreadsheet section only */}
      {isProcessing ? (
        <div className="flex-1 flex items-center justify-center rounded-xl border border-border/70 bg-card/60 shadow-sm p-8">
          <InvoiceProcessingState
            status={pollingState.status}
            progress={pollingState.progress}
            processingStage={pollingState.processingStage}
            errorMessage={pollingState.errorMessage}
            uploadedAt={invoice.uploaded_at}
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-border/70 bg-white shadow-sm overflow-hidden">
          {/* Toolbar — compact, Google Sheets-like */}
          <div className="flex items-center gap-1 px-2 py-1 border-b border-[#e0e0e0] bg-[#f9fbfd]">
            <Button
              size="sm"
              className="h-7 text-xs px-3"
              onClick={() => void handleSave()}
              disabled={saveState !== "dirty" && saveState !== "error"}
            >
              {saveState === "saving" ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Save className="size-3" />
              )}
              {saveState === "saving" ? "Saving..." : "Save"}
            </Button>
            <span className="w-px h-4 bg-[#dadce0] mx-0.5" />
            <Button variant="ghost" size="icon-xs" className="size-6" onClick={handleUndo} disabled={!canUndo} title="Undo (Ctrl+Z)">
              <Undo2 className="size-3" />
            </Button>
            <Button variant="ghost" size="icon-xs" className="size-6" onClick={handleRedo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)">
              <Redo2 className="size-3" />
            </Button>
            <Button variant="ghost" size="sm" className="h-7 text-xs px-2" onClick={handleReset} disabled={saveState === "idle" && !canUndo} title="Reset to last saved">
              <RotateCcw className="size-3" />
              Reset
            </Button>
            {saveState === "error" && saveError && (
              <span className="text-[11px] text-destructive truncate max-w-48">{saveError}</span>
            )}
            {saveState === "saved" && (
              <span className="text-[11px] text-emerald-600">Saved</span>
            )}
            <div className="flex-1" />
          </div>

          {/* Sheet Tabs — Google Sheets style */}
          <div className="flex items-end px-1 bg-[#f9fbfd] border-b border-[#e0e0e0]">
            <button
              onClick={() => setActiveSheet("data")}
              className={`relative px-3 py-1 text-[11px] font-medium rounded-t transition-colors ${
                activeSheet === "data"
                  ? "bg-white text-[#202124] border border-[#dadce0] border-b-white -mb-px z-10"
                  : "text-[#636363] hover:text-[#202124] hover:bg-[#e8eaed]"
              }`}
            >
              Items
            </button>
            <button
              onClick={() => setActiveSheet("categories")}
              className={`relative px-3 py-1 text-[11px] font-medium rounded-t transition-colors ${
                activeSheet === "categories"
                  ? "bg-white text-[#202124] border border-[#dadce0] border-b-white -mb-px z-10"
                  : "text-[#636363] hover:text-[#202124] hover:bg-[#e8eaed]"
              }`}
            >
              Categories
            </button>
            <button
              onClick={() => setActiveSheet("summary")}
              className={`relative px-3 py-1 text-[11px] font-medium rounded-t transition-colors ${
                activeSheet === "summary"
                  ? "bg-white text-[#202124] border border-[#dadce0] border-b-white -mb-px z-10"
                  : "text-[#636363] hover:text-[#202124] hover:bg-[#e8eaed]"
              }`}
            >
              Summary
            </button>
          </div>

          {/* Invoice Data sheet — always mounted, hidden when not active */}
          <div className={activeSheet === "data" ? "flex flex-col flex-1 min-h-0" : "hidden"}>
            {/* Formula Bar + Search — compact single row */}
            <div className="flex items-center px-1 border-b border-[#e0e0e0] gap-1 bg-white">
              <span className="w-12 text-[11px] font-medium text-[#636363] bg-[#f8f9fa] px-1.5 py-0.5 rounded-sm text-center border border-[#dadce0]">
                {String.fromCharCode(65 + activeCell.col)}{activeCell.row + 1}
              </span>
              <span className="text-[11px] text-[#636363] italic px-0.5">f<sub>x</sub></span>
              <input
                className="flex-1 text-[11px] font-[Arial,sans-serif] bg-transparent outline-none border-none py-1"
                value={activeCell.value}
                onChange={handleFormulaBarChange}
                onKeyDown={handleFormulaBarKeyDown}
                placeholder="Select a cell..."
              />
              {/* Separator */}
              <div className="w-px h-5 bg-[#dadce0]" />
              {/* Search input */}
              <div className="relative flex items-center">
                <svg className="absolute left-1.5 w-3 h-3 text-[#9aa0a6]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <input
                  className="w-40 text-[11px] font-[Arial,sans-serif] bg-[#f8f9fa] border border-[#dadce0] rounded-sm outline-none py-1 pl-6 pr-2 focus:border-[#1a73e8] focus:bg-white transition-colors"
                  value={searchQuery}
                  onChange={handleSearchChange}
                  placeholder="Search..."
                />
              </div>
            </div>

            {/* Spreadsheet */}
            <div ref={containerRef} className="invoice-spreadsheet flex-1 overflow-auto" />
          </div>

          {/* Summary sheet — only rendered when active */}
          <div className={activeSheet === "summary" ? "flex-1 overflow-auto p-6" : "hidden"}>
              <div className="max-w-lg space-y-4">
                <h3 className="text-sm font-semibold text-foreground uppercase tracking-wide">Invoice Summary</h3>
                <div className="rounded-lg border border-border/50 divide-y divide-border/50">
                  <div className="flex justify-between px-4 py-2.5 text-sm">
                    <span className="text-muted-foreground">Vendor</span>
                    <span className="font-medium">{invoice.vendor_name ?? "—"}</span>
                  </div>
                  <div className="flex justify-between px-4 py-2.5 text-sm">
                    <span className="text-muted-foreground">Invoice Number</span>
                    <span className="font-medium">{invoice.invoice_number ?? "—"}</span>
                  </div>
                  <div className="flex justify-between px-4 py-2.5 text-sm">
                    <span className="text-muted-foreground">Invoice Date</span>
                    <span className="font-medium">{invoice.invoice_date ? formatDate(invoice.invoice_date) : "—"}</span>
                  </div>
                  <div className="flex justify-between px-4 py-2.5 text-sm">
                    <span className="text-muted-foreground">Line Items</span>
                    <span className="font-medium">{invoice.line_items.length}</span>
                  </div>
                  <div className="flex justify-between px-4 py-2.5 text-sm">
                    <span className="text-muted-foreground">Subtotal</span>
                    <span className="font-medium">{formatCurrency(invoice.line_items.reduce((s, li) => s + (li.extended_price ?? 0), 0))}</span>
                  </div>
                  {invoiceCharges.tax > 0 && (
                    <div className="flex justify-between px-4 py-2.5 text-sm">
                      <span className="text-muted-foreground">Tax</span>
                      <span className="font-medium">{formatCurrency(invoiceCharges.tax)}</span>
                    </div>
                  )}
                  {invoiceCharges.freight > 0 && (
                    <div className="flex justify-between px-4 py-2.5 text-sm">
                      <span className="text-muted-foreground">Freight</span>
                      <span className="font-medium">{formatCurrency(invoiceCharges.freight)}</span>
                    </div>
                  )}
                  {invoiceCharges.shipping > 0 && (
                    <div className="flex justify-between px-4 py-2.5 text-sm">
                      <span className="text-muted-foreground">Shipping</span>
                      <span className="font-medium">{formatCurrency(invoiceCharges.shipping)}</span>
                    </div>
                  )}
                  {invoiceCharges.discount > 0 && (
                    <div className="flex justify-between px-4 py-2.5 text-sm">
                      <span className="text-muted-foreground">Discount</span>
                      <span className="font-medium text-emerald-600">-{formatCurrency(invoiceCharges.discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between px-4 py-3 text-sm font-semibold bg-muted/20">
                    <span>Total</span>
                    <span>{formatCurrency(invoice.total_amount)}</span>
                  </div>
                </div>
                {totalMismatch && (
                  <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Computed total ({formatCurrency(totalMismatch.computedTotal)}) does not match invoice total ({formatCurrency(totalMismatch.expectedTotal)})
                  </div>
                )}
              </div>
          </div>

          {/* Categories sheet */}
          <div className={activeSheet === "categories" ? "flex-1 overflow-auto p-6" : "hidden"}>
            <div className="max-w-xl space-y-4">
              <h3 className="text-sm font-semibold text-foreground uppercase tracking-wide">Category Breakdown</h3>
              <div className="rounded-lg border border-border/50 overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted/30 border-b border-border/50">
                      <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Category</th>
                      <th className="text-right px-4 py-2.5 font-medium text-muted-foreground">Items</th>
                      <th className="text-right px-4 py-2.5 font-medium text-muted-foreground">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {(() => {
                      const categoryMap = new Map<string, { count: number; amount: number }>();
                      for (const li of invoice.line_items) {
                        const cat = li.category || "Uncategorized";
                        const prev = categoryMap.get(cat) ?? { count: 0, amount: 0 };
                        categoryMap.set(cat, {
                          count: prev.count + 1,
                          amount: prev.amount + (li.extended_price ?? 0),
                        });
                      }
                      const sorted = [...categoryMap.entries()].sort((a, b) => b[1].amount - a[1].amount);
                      const grandTotal = sorted.reduce((s, [, v]) => s + v.amount, 0);

                      return (
                        <>
                          {sorted.map(([cat, { count, amount }]) => (
                            <tr key={cat} className="hover:bg-muted/20">
                              <td className="px-4 py-2.5 font-medium">{cat}</td>
                              <td className="px-4 py-2.5 text-right text-muted-foreground">{count}</td>
                              <td className="px-4 py-2.5 text-right">{formatCurrency(amount)}</td>
                            </tr>
                          ))}
                          <tr className="bg-muted/20 font-semibold">
                            <td className="px-4 py-3">Total</td>
                            <td className="px-4 py-3 text-right">{invoice.line_items.length}</td>
                            <td className="px-4 py-3 text-right">{formatCurrency(grandTotal)}</td>
                          </tr>
                        </>
                      );
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
