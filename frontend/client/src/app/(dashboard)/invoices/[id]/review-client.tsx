"use client";

import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { DocumentViewer } from "@/components/document-viewer";
import { InvoiceDetailTabs } from "@/components/invoice-detail-tabs";
import { InvoiceActionsBar } from "@/components/invoice-actions-bar";
import { InvoiceProcessingState } from "@/components/invoice-processing-state";
import { NonInvoiceBanner } from "@/components/non-invoice-banner";
import { ValidationErrorsBanner } from "@/components/validation-errors-banner";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";
import { useInvoicePolling } from "@/hooks/use-invoice-polling";
import { useAutoSave } from "@/hooks/use-auto-save";
import { isNonTerminalStatus } from "@/lib/invoice-status";
import { computeMismatchDetails, parseInvoiceCharges } from "@/lib/mismatch";
import { updateInvoice, saveReviewCorrections } from "@/lib/api-client";
import { Loader2, Check, AlertCircle } from "lucide-react";
import type { Invoice, InvoiceWithLineItems, InvoiceLineItem } from "@/types/database";
import type { DocumentKind } from "@/lib/document-kind";

interface InvoiceReviewClientProps {
  invoice: InvoiceWithLineItems;
  documentUrl: string | null;
  documentKind: DocumentKind;
}

export function InvoiceReviewClient({
  invoice: initialInvoice,
  documentUrl,
  documentKind,
}: InvoiceReviewClientProps) {
  const router = useRouter();
  const [invoice, setInvoice] = useState<InvoiceWithLineItems>(initialInvoice);

  // Snapshot of the invoice at load time — used for correction detection
  const originalSnapshotRef = useRef(initialInvoice);

  // Poll for status updates while invoice is being processed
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

  // Auto-save with debounce
  const handleAutoSave = useCallback(async (data: Pick<InvoiceWithLineItems, "id" | "vendor_name" | "invoice_number" | "invoice_date" | "total_amount" | "metadata" | "line_items">) => {
    const payload: Partial<Invoice> & { line_items: InvoiceLineItem[] } = {
      vendor_name: data.vendor_name,
      invoice_number: data.invoice_number,
      invoice_date: data.invoice_date,
      total_amount: data.total_amount,
      metadata: {
        ...(data.metadata ?? {}),
        line_items_edited: true,
      },
      line_items: data.line_items,
    };

    const updated = await updateInvoice(data.id, payload);
    const updatedWithItems = updated as Invoice & { line_items?: InvoiceLineItem[] };
    setInvoice((prev) => ({
      ...prev,
      ...updated,
      line_items: updatedWithItems.line_items ?? prev.line_items,
    }));

    // Fire correction detection in the background (non-blocking)
    const orig = originalSnapshotRef.current;
    saveReviewCorrections(data.id, {
      vendor_name: data.vendor_name ?? null,
      original: {
        line_items: orig.line_items.map((li) => ({
          id: li.id,
          category: li.category,
          description: li.description,
        })),
      },
      corrected: {
        line_items: data.line_items.map((li) => ({
          id: li.id,
          category: li.category,
          description: li.description,
        })),
      },
    }).catch(() => {
      // Correction detection is best-effort
    });
  }, []);

  // Only track editable fields for auto-save — status/progress changes from
  // actions like approve/reject/retry must NOT trigger a save.
  const saveableData = useMemo(() => ({
    id: invoice.id,
    vendor_name: invoice.vendor_name,
    invoice_number: invoice.invoice_number,
    invoice_date: invoice.invoice_date,
    total_amount: invoice.total_amount,
    metadata: invoice.metadata,
    line_items: invoice.line_items,
  }), [invoice.id, invoice.vendor_name, invoice.invoice_number, invoice.invoice_date, invoice.total_amount, invoice.metadata, invoice.line_items]);

  const { saveState, saveError, triggerSave } = useAutoSave({
    data: saveableData,
    onSave: handleAutoSave,
    enabled: !isProcessing,
  });

  // Ctrl+S / Cmd+S manual trigger
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        triggerSave();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [triggerSave]);

  const handleMetadataChange = useCallback(
    (updates: Partial<Invoice>) => {
      setInvoice((prev) => ({ ...prev, ...updates }));
    },
    []
  );

  const handleLineItemsChange = useCallback(
    (items: InvoiceLineItem[]) => {
      setInvoice((prev) => ({ ...prev, line_items: items }));
    },
    []
  );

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
        setInvoice((prev) => ({
          ...prev,
          status: "cancelled",
          duplicate_status: "confirmed_duplicate",
        }));
      } else {
        setInvoice((prev) => ({
          ...prev,
          duplicate_status: "dismissed",
        }));
      }
    },
    []
  );

  const handleDuplicateCheck = useCallback(() => {}, []);

  const liveErrorMessage = useMemo(() => {
    if (!invoice.error_message) return null;

    const errors = invoice.error_message
      .split(";")
      .map((e) => e.trim())
      .filter(Boolean);

    const remaining = errors.filter((error) => {
      if (error === "Missing invoice field: number") return !invoice.invoice_number;
      if (error === "Missing invoice field: date") return !invoice.invoice_date;
      if (error === "Missing invoice field: total") return invoice.total_amount == null;
      if (error === "Missing vendor field: name") return !invoice.vendor_name;

      const lineItemMatch = error.match(/^Line item (\d+): missing description$/);
      if (lineItemMatch) {
        const idx = parseInt(lineItemMatch[1], 10) - 1;
        const item = invoice.line_items[idx];
        return !item?.description;
      }

      return true;
    });

    return remaining.length > 0 ? remaining.join("; ") : null;
  }, [invoice.error_message, invoice.invoice_number, invoice.invoice_date, invoice.total_amount, invoice.vendor_name, invoice.line_items]);

  const invoiceCharges = useMemo(
    () => parseInvoiceCharges(invoice.metadata),
    [invoice.metadata]
  );

  const totalMismatch = useMemo(
    () => computeMismatchDetails(invoice.total_amount, invoice.line_items, invoiceCharges),
    [invoice.total_amount, invoice.line_items, invoiceCharges]
  );

  const extractionConfidence = useMemo(() => {
    const meta = invoice.metadata as Record<string, unknown> | null;
    if (!meta) return null;
    const confidence = meta.extraction_confidence as "high" | "medium" | "low" | undefined;
    const warnings = (meta.extraction_warnings ?? []) as string[];
    if (!confidence && warnings.length === 0) return null;
    if (confidence === "high" && warnings.length === 0) return null;
    return { confidence: confidence ?? "medium", warnings };
  }, [invoice.metadata]);

  return (
    <>
      {/* Actions bar + save status */}
      <div className="flex items-center justify-between">
        {/* Auto-save status pill */}
        {!isProcessing && (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {saveState === "saving" && (
              <>
                <Loader2 className="size-3 animate-spin" />
                <span>Saving...</span>
              </>
            )}
            {saveState === "saved" && (
              <>
                <Check className="size-3 text-emerald-500" />
                <span>Saved</span>
              </>
            )}
            {saveState === "dirty" && (
              <span className="text-amber-500">Unsaved changes</span>
            )}
            {saveState === "error" && (
              <>
                <AlertCircle className="size-3 text-destructive" />
                <button
                  onClick={triggerSave}
                  className="text-destructive underline underline-offset-2 hover:no-underline"
                >
                  {saveError ? `Error: ${saveError} — retry` : "Save failed — retry"}
                </button>
              </>
            )}
          </div>
        )}
        {isProcessing && <div />}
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

      {/* Critical banners — always visible above tabs when NOT processing */}
      {!isProcessing && (
        <>
          {invoice.is_non_invoice &&
            !(invoice.metadata as Record<string, unknown>)?.non_invoice_override && (
            <NonInvoiceBanner
              invoiceId={invoice.id}
              documentType={
                ((invoice.metadata as Record<string, unknown>)?.document_type as string) ?? "unknown"
              }
              onOverride={() => {
                setInvoice((prev) => ({
                  ...prev,
                  is_non_invoice: false,
                  metadata: {
                    ...prev.metadata,
                    non_invoice_override: true,
                  },
                }));
              }}
            />
          )}
          {liveErrorMessage && (
            <ValidationErrorsBanner errorMessage={liveErrorMessage} />
          )}
        </>
      )}

      {/* Side-by-side resizable layout */}
      <ResizablePanelGroup
        className="min-h-[600px] rounded-lg"
      >
        {/* Left: document viewer */}
        <ResizablePanel defaultSize="50%" minSize="30%">
          <div className="h-full overflow-auto pr-2">
            <DocumentViewer documentUrl={documentUrl} documentKind={documentKind} />
          </div>
        </ResizablePanel>

        <ResizableHandle withHandle />

        {/* Right: processing state OR tabbed content */}
        <ResizablePanel defaultSize="50%" minSize="30%">
          <div className="h-full overflow-auto pl-2">
            {isProcessing ? (
              <InvoiceProcessingState
                status={pollingState.status}
                progress={pollingState.progress}
                processingStage={pollingState.processingStage}
                errorMessage={pollingState.errorMessage}
                uploadedAt={invoice.uploaded_at}
              />
            ) : (
              <InvoiceDetailTabs
                invoice={invoice}
                onMetadataChange={handleMetadataChange}
                onLineItemsChange={handleLineItemsChange}
                onDuplicateResolved={handleDuplicateResolved}
                charges={invoiceCharges}
                totalMismatch={totalMismatch}
                extractionConfidence={extractionConfidence}
              />
            )}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </>
  );
}
