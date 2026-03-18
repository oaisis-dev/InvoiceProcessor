"use client";

import { useState, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { DocumentViewer } from "@/components/document-viewer";
import { InvoiceMetadataForm } from "@/components/invoice-metadata-form";
import { LineItemsTable } from "@/components/line-items-table";
import { InvoiceActionsBar } from "@/components/invoice-actions-bar";
import { InvoiceProcessingState } from "@/components/invoice-processing-state";
import { EmailContextBanner } from "@/components/email-context-banner";
import { DuplicateWarningBanner } from "@/components/duplicate-warning-banner";
import { NonInvoiceBanner } from "@/components/non-invoice-banner";
import { TotalMismatchBanner } from "@/components/total-mismatch-banner";
import { ExtractionConfidenceBanner } from "@/components/extraction-confidence-banner";
import { ValidationErrorsBanner } from "@/components/validation-errors-banner";
import { useInvoicePolling } from "@/hooks/use-invoice-polling";
import { isNonTerminalStatus } from "@/lib/invoice-status";
import { computeMismatchDetails, parseInvoiceCharges } from "@/lib/mismatch";
import { updateInvoice, saveReviewCorrections } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Loader2, Save } from "lucide-react";
import type { Invoice, InvoiceWithLineItems, InvoiceLineItem } from "@/types/database";
import type { DocumentKind } from "@/lib/document-kind";

interface InvoiceReviewClientProps {
  invoice: InvoiceWithLineItems;
  documentUrl: string | null;
  documentKind: DocumentKind;
}

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

export function InvoiceReviewClient({
  invoice: initialInvoice,
  documentUrl,
  documentKind,
}: InvoiceReviewClientProps) {
  const router = useRouter();
  const [invoice, setInvoice] = useState<InvoiceWithLineItems>(initialInvoice);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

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

  // Show the processing/failed state card instead of review UI when the
  // invoice hasn't reached a reviewable state yet (or failed before it could).
  const isProcessing =
    isNonTerminalStatus(pollingState.status) || pollingState.status === "failed";

  const markDirty = useCallback(() => {
    setSaveError(null);
    setSaveState((prev) => (prev === "saving" ? prev : "dirty"));
  }, []);

  const handleMetadataChange = useCallback(
    (updates: Partial<Invoice>) => {
      setInvoice((prev) => ({ ...prev, ...updates }));
      markDirty();
    },
    [markDirty]
  );

  const handleLineItemsChange = useCallback(
    (items: InvoiceLineItem[]) => {
      setInvoice((prev) => ({ ...prev, line_items: items }));
      markDirty();
    },
    [markDirty]
  );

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
      const updated = await updateInvoice(invoice.id, payload);
      const updatedWithItems = updated as Invoice & { line_items?: InvoiceLineItem[] };
      setInvoice((prev) => ({
        ...prev,
        ...updated,
        line_items: updatedWithItems.line_items ?? prev.line_items,
      }));
      setSaveState("saved");

      // Fire correction detection in the background (non-blocking)
      const orig = originalSnapshotRef.current;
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
      }).catch(() => {
        // Correction detection is best-effort — don't fail the save
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Save failed";
      setSaveError(message);
      setSaveState("error");
    }
  }, [invoice, saveState]);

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

  // No-op: router.refresh() in the actions bar causes the parent Server
  // Component to remount this client component with fresh props.
  const handleDuplicateCheck = useCallback(() => {}, []);

  // Reactively filter out validation errors that the user has already fixed.
  // The server error_message is a static semicolon-separated string like
  // "Missing invoice field: date; Missing vendor field: name". As the user
  // fills in the missing fields, the corresponding errors disappear.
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

      // "Line item 1: missing description" — check if the line item now has a description
      const lineItemMatch = error.match(/^Line item (\d+): missing description$/);
      if (lineItemMatch) {
        const idx = parseInt(lineItemMatch[1], 10) - 1; // 1-indexed → 0-indexed
        const item = invoice.line_items[idx];
        return !item?.description;
      }

      // Unknown error format — keep it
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

  const saveStateMessage = useMemo(() => {
    if (saveState === "dirty") return "Unsaved changes";
    if (saveState === "saving") return "Saving changes...";
    if (saveState === "saved") return "All changes saved";
    if (saveState === "error") return "Save failed";
    return "No changes yet";
  }, [saveState]);

  return (
    <>
      {/* Actions bar */}
      <div className="flex justify-end">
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

      {/* Save bar — hidden while processing */}
      {!isProcessing && (
        <div className="flex items-center justify-between rounded-lg border border-border/70 bg-background/60 px-4 py-2">
          <p className="text-sm text-muted-foreground">
            {saveStateMessage}
            {saveState === "error" && saveError ? `: ${saveError}` : ""}
          </p>
          <Button
            size="sm"
            onClick={handleSave}
            disabled={saveState !== "dirty" && saveState !== "error"}
          >
            {saveState === "saving" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Save className="size-4" />
            )}
            {saveState === "saving" ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      )}

      {/* Banners — only shown when NOT processing */}
      {!isProcessing && (
        <>
          {/* Non-invoice detection banner */}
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

          {/* Duplicate warning banner — only shown for suspected duplicates */}
          {invoice.duplicate_status === "suspected" && invoice.duplicate_group && (
            <DuplicateWarningBanner
              invoiceId={invoice.id}
              duplicateStatus={invoice.duplicate_status}
              duplicateGroup={invoice.duplicate_group}
              onResolved={handleDuplicateResolved}
            />
          )}

          {/* Email context banner — only shown for email-sourced invoices */}
          {invoice.source === "email" && invoice.email_context && (
            <EmailContextBanner
              fromEmail={invoice.email_context.from_email}
              subject={invoice.email_context.subject}
              receivedAt={invoice.email_context.received_at}
            />
          )}

          {/* Validation errors banner — reactively hides resolved errors */}
          {liveErrorMessage && (
            <ValidationErrorsBanner errorMessage={liveErrorMessage} />
          )}

          {/* Extraction confidence banner — shown when confidence is not high */}
          {extractionConfidence && (
            <ExtractionConfidenceBanner
              confidence={extractionConfidence.confidence}
              warnings={extractionConfidence.warnings}
            />
          )}

          {/* Total mismatch banner — auto-resolves when totals match */}
          {totalMismatch && (
            <TotalMismatchBanner
              expectedTotal={totalMismatch.expectedTotal}
              computedTotal={totalMismatch.computedTotal}
              extractionConfidence={
                (invoice.metadata as Record<string, unknown>)?.extraction_confidence as string | undefined
              }
            />
          )}
        </>
      )}

      {/* Side-by-side layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Left: document viewer with sticky positioning */}
        <div className="lg:sticky lg:top-6 lg:self-start">
          <DocumentViewer documentUrl={documentUrl} documentKind={documentKind} />
        </div>

        {/* Right: processing state OR metadata + line items */}
        <div className="flex flex-col gap-6">
          {isProcessing ? (
            <InvoiceProcessingState
              status={pollingState.status}
              progress={pollingState.progress}
              processingStage={pollingState.processingStage}
              errorMessage={pollingState.errorMessage}
              uploadedAt={invoice.uploaded_at}
            />
          ) : (
            <>
              <InvoiceMetadataForm
                invoice={invoice}
                onChange={handleMetadataChange}
              />
              <LineItemsTable
                invoiceId={invoice.id}
                lineItems={invoice.line_items}
                onChange={handleLineItemsChange}
                charges={invoiceCharges}
              />
            </>
          )}
        </div>
      </div>
    </>
  );
}
