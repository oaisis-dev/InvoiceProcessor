"use client";

import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { InvoiceActionsBar } from "@/components/invoice/invoice-actions-bar";
import { InvoiceProcessingState } from "@/components/invoice/invoice-processing-state";
import { NonInvoiceBanner } from "@/components/invoice/non-invoice-banner";
import { DuplicateWarningBanner } from "@/components/invoice/duplicate-warning-banner";
import { ValidationErrorsBanner } from "@/components/invoice/validation-errors-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import { useInvoicePolling } from "@/hooks/use-invoice-polling";
import { isNonTerminalStatus, formatStatusLabel, statusToVariant } from "@/lib/invoice/invoice-status";
import { computeMismatchDetails, parseInvoiceCharges } from "@/lib/invoice/mismatch";
import { updateInvoice, saveReviewCorrections } from "@/lib/api/api-client";
import { formatCurrency, formatDate, getInvoiceCurrency } from "@/lib/format";
import { AlertTriangle, FileText, Columns3 } from "lucide-react";
import type { Invoice, InvoiceWithLineItems, InvoiceLineItem } from "@/types/database";
import { Button } from "@/components/ui/button";
// ResizablePanelGroup deferred — using flex layout to avoid Univer remount on toggle
import { getDocumentKind } from "@/lib/invoice/document-kind";
import { SpreadsheetGrid } from "../spreadsheet";
import type { SpreadsheetGridHandle, SaveState } from "../spreadsheet";
import { FieldMappingPanel } from "../field-mapping/field-mapping-panel";
import { DocumentViewer } from "../viewers/document-viewer";

type RightPanel = "none" | "pdf" | "field-map";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface InvoiceSpreadsheetViewProps {
  invoice: InvoiceWithLineItems;
  documentUrl: string | null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseNum(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}

// Column config — engine-agnostic (just widths)
const COLUMN_CONFIG: { width: number }[] = [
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

/** Convert InvoiceWithLineItems → spreadsheet row data. Row 0 = column labels, Row 1+ = data */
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

/** Build Summary sheet data for Univer */
function toSummarySheetData(
  invoice: InvoiceWithLineItems,
  invoiceCharges: { tax: number; freight: number; shipping: number; discount: number },
): { name: string; data: (string | number)[][]; columns: { width: number }[] } {
  const subtotal = invoice.line_items.reduce((s, li) => s + (li.extended_price ?? 0), 0);
  const rows: (string | number)[][] = [
    ["Field", "Value"],
    ["Vendor", invoice.vendor_name ?? ""],
    ["Invoice Number", invoice.invoice_number ?? ""],
    ["Invoice Date", invoice.invoice_date ?? ""],
    ["Line Items", invoice.line_items.length],
    ["Subtotal", subtotal],
  ];
  if (invoiceCharges.tax > 0) rows.push(["Tax", invoiceCharges.tax]);
  if (invoiceCharges.freight > 0) rows.push(["Freight", invoiceCharges.freight]);
  if (invoiceCharges.shipping > 0) rows.push(["Shipping", invoiceCharges.shipping]);
  if (invoiceCharges.discount > 0) rows.push(["Discount", -invoiceCharges.discount]);
  rows.push(["Total", invoice.total_amount ?? 0]);
  return { name: "Summary", data: rows, columns: [{ width: 160 }, { width: 160 }] };
}

/** Build Categories sheet data for Univer */
function toCategoriesSheetData(
  invoice: InvoiceWithLineItems,
): { name: string; data: (string | number)[][]; columns: { width: number }[] } {
  const categoryMap = new Map<string, { count: number; amount: number }>();
  for (const li of invoice.line_items) {
    const cat = li.category || "Uncategorized";
    const prev = categoryMap.get(cat) ?? { count: 0, amount: 0 };
    categoryMap.set(cat, { count: prev.count + 1, amount: prev.amount + (li.extended_price ?? 0) });
  }
  const sorted = [...categoryMap.entries()].sort((a, b) => b[1].amount - a[1].amount);
  const grandTotal = sorted.reduce((s, [, v]) => s + v.amount, 0);
  const rows: (string | number)[][] = [
    ["Category", "Items", "Amount"],
    ...sorted.map(([cat, { count, amount }]) => [cat, count, amount] as (string | number)[]),
    ["Total", invoice.line_items.length, grandTotal],
  ];
  return { name: "Categories", data: rows, columns: [{ width: 180 }, { width: 80 }, { width: 120 }] };
}

/** Read spreadsheet data → { invoiceUpdates, lineItems } */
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
        raw_payload: existing?.raw_payload ?? null,
        normalized_payload: existing?.normalized_payload ?? null,
        unresolved_labels: existing?.unresolved_labels ?? null,
        excluded_labels: existing?.excluded_labels ?? null,
        matched_mapping_ids: existing?.matched_mapping_ids ?? null,
        created_at: existing?.created_at ?? new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    })
    .filter((item): item is InvoiceLineItem => item !== null)
    .map((item, i) => ({ ...item, sort_order: i + 1 })); // Renumber after filter

  return { invoiceUpdates, lineItems };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function InvoiceSpreadsheetView({
  invoice: initialInvoice,
  documentUrl,
}: InvoiceSpreadsheetViewProps) {
  const router = useRouter();
  const [invoice, setInvoice] = useState<InvoiceWithLineItems>(initialInvoice);
  const [saveState, setSaveState] = useState<SaveState>("idle"); // TODO: wire to UI
  const [saveError, setSaveError] = useState<string | null>(null); // eslint-disable-line @typescript-eslint/no-unused-vars
  // Tabs managed by Univer's built-in sheet tab bar

  // Right panel (PDF or Field Map)
  const [rightPanel, setRightPanel] = useState<RightPanel>("none");
  const [unmappedCount, setUnmappedCount] = useState(0);
  const togglePanel = useCallback((panel: "pdf" | "field-map") => {
    setRightPanel((p) => (p === panel ? "none" : panel));
  }, []);
  const documentKind = useMemo(
    () => getDocumentKind({ storedPath: invoice.stored_path, originalFilename: invoice.original_filename }),
    [invoice.stored_path, invoice.original_filename]
  );
  const hasRightPanel = rightPanel !== "none";
  const currency = getInvoiceCurrency(invoice);

  const baselineRef = useRef(initialInvoice);
  const invoiceRef = useRef(invoice);
  useEffect(() => { invoiceRef.current = invoice; }, [invoice]);

  const MAX_UNDO = 50;
  const [undoStack, setUndoStack] = useState<InvoiceWithLineItems[]>([]);
  const [redoStack, setRedoStack] = useState<InvoiceWithLineItems[]>([]);

  // SpreadsheetGrid ref
  const gridRef = useRef<SpreadsheetGridHandle>(null);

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
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const preEditSnapshotRef = useRef<InvoiceWithLineItems | null>(null);

  const syncFromSpreadsheet = useCallback(() => {
    const grid = gridRef.current;
    if (!grid) return;

    // Capture the pre-edit state for undo (only once per edit burst)
    if (!preEditSnapshotRef.current) {
      preEditSnapshotRef.current = invoiceRef.current;
    }

    // Clear previous debounce
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);

    // Debounce: apply the change after 300ms of no further edits
    syncTimerRef.current = setTimeout(() => {
      const gridNow = gridRef.current;
      if (!gridNow) return;
      const data = gridNow.getData() as unknown[][];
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

  // Clean up debounce timer
  useEffect(() => {
    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, []);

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
          const container = gridRef.current?.getContainer();
          const inGrid = container?.contains(active);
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

  const invoiceCharges = useMemo(() => parseInvoiceCharges(invoice.normalized_document), [invoice.normalized_document]);
  const totalMismatch = useMemo(
    () => computeMismatchDetails(invoice.total_amount, invoice.line_items, invoiceCharges),
    [invoice.total_amount, invoice.line_items, invoiceCharges]
  );

  // Tab handlers

  // Spreadsheet data (memoized to avoid unnecessary re-renders of SpreadsheetGrid)
  const spreadsheetData = useMemo(() => toSpreadsheetData(invoice), [invoice]);
  const extraSheets = useMemo(() => [
    toSummarySheetData(invoice, invoiceCharges),
    toCategoriesSheetData(invoice),
  ], [invoice, invoiceCharges]);

  // No-op: Univer's built-in formula bar shows the selected cell value natively
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  const handleSelectionChange = useCallback(() => {}, []);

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
        <div className="flex items-center gap-2">
          {documentUrl && (
            <Button
              variant={rightPanel === "pdf" ? "default" : "outline"}
              size="sm"
              onClick={() => togglePanel("pdf")}
            >
              <FileText className="size-4 mr-1" />
              PDF
            </Button>
          )}
          {!isProcessing && invoice.raw_extraction && (
            <Button
              variant={rightPanel === "field-map" ? "default" : "outline"}
              size="sm"
              onClick={() => togglePanel("field-map")}
            >
              <Columns3 className="size-4 mr-1" />
              Field Map
              {unmappedCount > 0 && (
                <span className="ml-1 rounded-full bg-amber-100 px-1.5 text-[10px] font-medium text-amber-800">
                  {unmappedCount}
                </span>
              )}
            </Button>
          )}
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
              Total mismatch: expected {formatCurrency(totalMismatch.expectedTotal, currency)}, computed {formatCurrency(totalMismatch.computedTotal, currency)}
            </div>
          )}
        </div>
      )}

      {/* Card — spreadsheet + optional right panel */}
      {isProcessing ? (
        <div className="flex-1 flex items-center justify-center border border-border bg-card p-8">
          <InvoiceProcessingState
            status={pollingState.status}
            progress={pollingState.progress}
            processingStage={pollingState.processingStage}
            errorMessage={pollingState.errorMessage}
            uploadedAt={invoice.uploaded_at}
          />
        </div>
      ) : (
        <div className="flex flex-1 min-h-0">
          <div className={`${hasRightPanel ? "w-[60%]" : "w-full"} flex flex-col min-h-0 border border-border bg-white overflow-hidden`}>
            <SpreadsheetGrid
              ref={gridRef}
              data={spreadsheetData}
              columns={COLUMN_CONFIG}
              columnHeaders={COLUMN_HEADERS}
              minRows={invoice.line_items.length}
              enabled={!isProcessing}
              onDataChange={syncFromSpreadsheet}
              onSelectionChange={handleSelectionChange}
              extraSheets={extraSheets}
            />
          </div>
          {rightPanel === "pdf" && documentUrl && (
            <div className="w-[40%] border border-l-0 border-border overflow-hidden">
              <DocumentViewer documentUrl={documentUrl} documentKind={documentKind} />
            </div>
          )}
          {/* Always mounted (hidden when inactive) to preserve state across toggles */}
          <div className={`w-[40%] border border-l-0 border-border overflow-hidden ${rightPanel === "field-map" ? "" : "hidden"}`}>
            <FieldMappingPanel
              invoiceId={invoice.id}
              vendorName={invoice.vendor_name}
              rawExtraction={invoice.raw_extraction}
              detectedSettings={invoice.detected_settings ?? null}
              onUnmappedCount={setUnmappedCount}
              onClose={() => setRightPanel("none")}
              visible={rightPanel === "field-map"}
            />
          </div>
        </div>
      )}
    </div>
  );
}
