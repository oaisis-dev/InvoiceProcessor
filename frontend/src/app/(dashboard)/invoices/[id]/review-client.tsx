"use client";

import { useState, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { PdfViewer } from "@/components/pdf-viewer";
import { InvoiceMetadataForm } from "@/components/invoice-metadata-form";
import { LineItemsTable } from "@/components/line-items-table";
import { InvoiceActionsBar } from "@/components/invoice-actions-bar";
import { EmailContextBanner } from "@/components/email-context-banner";
import { DuplicateWarningBanner } from "@/components/duplicate-warning-banner";
import { TotalMismatchBanner } from "@/components/total-mismatch-banner";
import { ValidationErrorsBanner } from "@/components/validation-errors-banner";
import { updateInvoice } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Loader2, Save } from "lucide-react";
import type { Invoice, InvoiceWithLineItems, InvoiceLineItem } from "@/types/database";

interface InvoiceReviewClientProps {
  invoice: InvoiceWithLineItems;
  pdfUrl: string | null;
}

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

export function InvoiceReviewClient({ invoice: initialInvoice, pdfUrl }: InvoiceReviewClientProps) {
  const router = useRouter();
  const [invoice, setInvoice] = useState<InvoiceWithLineItems>(initialInvoice);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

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

  const totalMismatch = useMemo(() => {
    if (invoice.total_amount == null) return null;
    const prices = invoice.line_items
      .map((item) => item.extended_price)
      .filter((p): p is number => p != null);
    if (prices.length === 0) return null;
    const computed = Math.round(prices.reduce((s, p) => s + p, 0) * 100) / 100;
    const expected = Math.round(invoice.total_amount * 100) / 100;
    if (expected === computed) return null;
    return { expectedTotal: expected, computedTotal: computed };
  }, [invoice.total_amount, invoice.line_items]);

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

      {/* Validation errors banner — shown when pipeline completed with errors */}
      {invoice.error_message && (
        <ValidationErrorsBanner errorMessage={invoice.error_message} />
      )}

      {/* Total mismatch banner — auto-resolves when totals match */}
      {totalMismatch && (
        <TotalMismatchBanner
          expectedTotal={totalMismatch.expectedTotal}
          computedTotal={totalMismatch.computedTotal}
        />
      )}

      {/* Side-by-side layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Left: PDF viewer with sticky positioning */}
        <div className="lg:sticky lg:top-6 lg:self-start">
          <PdfViewer fileUrl={pdfUrl} />
        </div>

        {/* Right: metadata + line items, scrollable */}
        <div className="flex flex-col gap-6">
          <InvoiceMetadataForm
            invoice={invoice}
            onChange={handleMetadataChange}
          />
          <LineItemsTable
            invoiceId={invoice.id}
            lineItems={invoice.line_items}
            onChange={handleLineItemsChange}
          />
        </div>
      </div>
    </>
  );
}
