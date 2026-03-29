"use client";

import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { InvoiceActionsBar } from "@/components/invoice-actions-bar";
import { InvoiceProcessingState } from "@/components/invoice-processing-state";
import { NonInvoiceBanner } from "@/components/non-invoice-banner";
import { DuplicateWarningBanner } from "@/components/duplicate-warning-banner";
import { ValidationErrorsBanner } from "@/components/validation-errors-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import { BackButton } from "@/components/back-button";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useInvoicePolling } from "@/hooks/use-invoice-polling";
import { isNonTerminalStatus, formatStatusLabel, statusToVariant } from "@/lib/invoice-status";
import { computeMismatchDetails, parseInvoiceCharges } from "@/lib/mismatch";
import { updateInvoice, saveReviewCorrections } from "@/lib/api-client";
import { formatCurrency, formatDate } from "@/lib/format";
import {
  Loader2, Save, Undo2, Redo2, RotateCcw, FileText,
  FileSpreadsheet, AlertTriangle,
} from "lucide-react";
import type { Invoice, InvoiceWithLineItems, InvoiceLineItem } from "@/types/database";
import type { SpreadsheetInstance, WorksheetInstance } from "jspreadsheet-ce";
import "./invoice-spreadsheet-view.css";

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

/** Convert InvoiceWithLineItems → jspreadsheet row data (CellValue = string|number|boolean, no null) */
function toSpreadsheetData(invoice: InvoiceWithLineItems): (string | number)[][] {
  const v = (val: string | number | null | undefined): string | number => val ?? "";
  if (invoice.line_items.length === 0) {
    return [[
      v(invoice.vendor_name), v(invoice.invoice_number), v(invoice.invoice_date),
      "", "", "", "", "", "",
    ]];
  }
  return invoice.line_items.map((item) => [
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
}

/** Read jspreadsheet data → { invoiceUpdates, lineItems } */
function fromSpreadsheetData(
  data: unknown[][],
  invoiceId: string,
  existingItems: InvoiceLineItem[],
): { invoiceUpdates: Partial<Invoice>; lineItems: InvoiceLineItem[] } {
  // Invoice-level fields from first row
  const invoiceUpdates: Partial<Invoice> = {
    vendor_name: (data[0]?.[0] as string) || null,
    invoice_number: (data[0]?.[1] as string) || null,
    invoice_date: (data[0]?.[2] as string) || null,
  };

  // Map rows back to line items, preserving existing item mapping by original index.
  // Empty rows get null'd out and filtered after mapping to keep indices aligned.
  const lineItems: InvoiceLineItem[] = data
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

// Column config for jspreadsheet
const COLUMN_CONFIG: import("jspreadsheet-ce").Column[] = [
  { title: "Vendor Name", width: 140, type: "text" as const },
  { title: "Invoice Number", width: 120, type: "text" as const },
  { title: "Invoice Date", width: 110, type: "text" as const },
  { title: "Item Description", width: 300, type: "text" as const },
  { title: "Item Quantity", width: 100, type: "numeric" as const, decimal: ".", mask: "#,##0.000" },
  { title: "Item Amount ($)", width: 120, type: "numeric" as const, decimal: ".", mask: "$ #,##0.00" },
  { title: "Tax ($)", width: 90, type: "numeric" as const, decimal: ".", mask: "$ #,##0.00" },
  { title: "Category", width: 130, type: "text" as const },
  { title: "Account", width: 80, type: "numeric" as const },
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

  const baselineRef = useRef(initialInvoice);
  const invoiceRef = useRef(invoice);
  useEffect(() => { invoiceRef.current = invoice; }, [invoice]);

  const MAX_UNDO = 50;
  const [undoStack, setUndoStack] = useState<InvoiceWithLineItems[]>([]);
  const [redoStack, setRedoStack] = useState<InvoiceWithLineItems[]>([]);

  // jspreadsheet refs
  const containerRef = useRef<HTMLDivElement>(null);
  const spreadsheetRef = useRef<SpreadsheetInstance | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const jssModuleRef = useRef<any>(null);
  const suppressRef = useRef(false);

  // Helper to get the active worksheet instance
  const getWorksheet = (): WorksheetInstance | null =>
    spreadsheetRef.current?.worksheets?.[0] ?? null;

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
    if (!containerRef.current || spreadsheetRef.current || isProcessing) return;
    let mounted = true;

    (async () => {
      const jssModule = (await import("jspreadsheet-ce")).default;
      jssModuleRef.current = jssModule;
      // CSS imports — safe to call multiple times, webpack deduplicates
      await import("jspreadsheet-ce/dist/jspreadsheet.css" as string);
      await import("jsuites/dist/jsuites.css" as string);

      if (!mounted || !containerRef.current) return;

      const result = jssModule(containerRef.current, {
        about: false,
        tabs: false,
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
        onselection: (
          _instance: WorksheetInstance,
          x1: number | string, y1: number | string,
        ) => {
          const col = Number(x1);
          const row = Number(y1);
          const ws = getWorksheet();
          const value = ws?.getValueFromCoords?.(col, row);
          setActiveCell({ col, row, value: value != null ? String(value) : "" });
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
          allowManualInsertColumn: false,
          columnDrag: false,
          rowDrag: true,
          columnResize: true,
          columnSorting: false,
          search: true,
          tableOverflow: true,
          tableWidth: "100%",
          tableHeight: `${window.innerHeight - 200}px`,
          defaultColAlign: "left",
        }],
      });
      spreadsheetRef.current = result as unknown as SpreadsheetInstance;
    })();

    return () => {
      mounted = false;
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      if (spreadsheetRef.current && containerRef.current && jssModuleRef.current) {
        try {
          jssModuleRef.current.destroy(containerRef.current);
        } catch {
          // Ignore cleanup errors
        }
        spreadsheetRef.current = null;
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

  // Toolbar actions
  const handleAddRow = useCallback(() => {
    getWorksheet()?.insertRow();
  }, []);

  const handleExportCsv = useCallback(() => {
    getWorksheet()?.download?.();
  }, []);

  // Formula bar change
  const handleFormulaBarChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setActiveCell((prev) => ({ ...prev, value: e.target.value }));
  }, []);

  const handleFormulaBarSubmit = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      getWorksheet()?.setValueFromCoords?.(activeCell.col, activeCell.row, activeCell.value);
    }
  }, [activeCell]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="flex flex-col h-[calc(100vh-64px)] p-4">
      <div className="flex-1 flex flex-col rounded-xl border border-border/70 bg-card/60 shadow-sm overflow-hidden">
        {/* Page Header */}
        <div className="flex items-center justify-between px-4 py-2 border-b">
          <div className="flex items-center gap-3">
            <BackButton />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold text-foreground">
                  {invoice.invoice_number
                    ? `Invoice #${invoice.invoice_number}`
                    : invoice.original_filename}
                </h1>
                <StatusBadge variant={statusToVariant(invoice.status)}>
                  {formatStatusLabel(invoice.status)}
                </StatusBadge>
                {invoice.duplicate_status === "suspected" && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                    <AlertTriangle className="size-3" aria-hidden="true" />
                    Possible Duplicate
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {invoice.vendor_name ?? "Unknown vendor"}
                {invoice.invoice_date && ` — ${formatDate(invoice.invoice_date)}`}
              </p>
            </div>
          </div>
          <InvoiceActionsBar
            invoice={invoice}
            onApprove={handleApprove}
            onExport={handleExport}
            onReject={handleReject}
            onRetry={handleRetry}
            onCheckDuplicate={handleDuplicateCheck}
            onDelete={handleDelete}
          />
        </div>

        {/* Banners — only render when there's content */}
        {!isProcessing && (showNonInvoiceBanner || showDuplicateBanner || liveErrorMessage || totalMismatch) && (
          <div className="flex flex-col gap-2 px-4 py-2 border-b">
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

        {isProcessing ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <InvoiceProcessingState
              status={pollingState.status}
              progress={pollingState.progress}
              processingStage={pollingState.processingStage}
              errorMessage={pollingState.errorMessage}
              uploadedAt={invoice.uploaded_at}
            />
          </div>
        ) : (
          <>
          {/* Toolbar */}
          <div className="flex items-center gap-1 px-3 py-1.5 border-b bg-muted/20">
            <Button
              size="sm"
              onClick={() => void handleSave()}
              disabled={saveState !== "dirty" && saveState !== "error"}
            >
              {saveState === "saving" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Save className="size-3.5" />
              )}
              {saveState === "saving" ? "Saving..." : "Save"}
            </Button>
            <Separator orientation="vertical" className="h-5 mx-1" />
            <Button variant="ghost" size="icon-xs" onClick={handleUndo} disabled={!canUndo} title="Undo (Ctrl+Z)">
              <Undo2 className="size-3.5" />
            </Button>
            <Button variant="ghost" size="icon-xs" onClick={handleRedo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)">
              <Redo2 className="size-3.5" />
            </Button>
            <Button variant="ghost" size="sm" onClick={handleReset} disabled={saveState === "idle" && !canUndo} title="Reset to last saved">
              <RotateCcw className="size-3.5" />
            </Button>
            <Separator orientation="vertical" className="h-5 mx-1" />
            <Button variant="ghost" size="sm" onClick={handleExportCsv}>
              <FileSpreadsheet className="size-3.5" />
              Export CSV
            </Button>
            <Button variant="ghost" size="sm" onClick={handleAddRow}>
              + Add Row
            </Button>
            <Separator orientation="vertical" className="h-5 mx-1" />
            {documentUrl && (
              <Button variant="ghost" size="sm" asChild>
                <a href={documentUrl} target="_blank" rel="noopener noreferrer">
                  <FileText className="size-3.5" />
                  View PDF
                </a>
              </Button>
            )}
            <div className="flex-1" />
            <span className="text-xs text-muted-foreground">
              {saveState === "saved" && "All changes saved"}
              {saveState === "dirty" && <span className="text-amber-500">Unsaved changes</span>}
              {saveState === "error" && (
                <span className="text-destructive">{saveError ?? "Save failed"}</span>
              )}
              {saveState === "idle" && `${invoice.line_items.length} items`}
            </span>
          </div>

          {/* Formula Bar */}
          <div className="flex items-center px-3 py-1 border-b gap-2 bg-background">
            <span className="w-14 text-xs font-medium bg-muted/40 px-2 py-0.5 rounded text-center border">
              {String.fromCharCode(65 + activeCell.col)}{activeCell.row + 1}
            </span>
            <Separator orientation="vertical" className="h-4" />
            <span className="text-xs text-muted-foreground italic">fx</span>
            <input
              className="flex-1 text-sm bg-transparent outline-none border-none"
              value={activeCell.value}
              onChange={handleFormulaBarChange}
              onKeyDown={handleFormulaBarSubmit}
              placeholder="Select a cell..."
            />
          </div>

          {/* Spreadsheet */}
          <div ref={containerRef} className="invoice-spreadsheet flex-1 overflow-auto" />

          {/* Sheet Tabs */}
          <div className="flex items-center px-3 py-1 border-t bg-muted/20 gap-1">
            <button className="px-3 py-1 text-xs font-medium bg-background border border-border rounded-t-md">
              Invoice Data
            </button>
            <button className="px-3 py-1 text-xs text-muted-foreground hover:bg-muted/40 rounded-t-md">
              Summary
            </button>
          </div>
        </>
      )}
      </div>
    </div>
  );
}
