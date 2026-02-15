"use client";

import { useState, useCallback, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { PdfViewer } from "@/components/pdf-viewer";
import { InvoiceMetadataForm } from "@/components/invoice-metadata-form";
import { LineItemsTable } from "@/components/line-items-table";
import { InvoiceActionsBar } from "@/components/invoice-actions-bar";
import { EmailContextBanner } from "@/components/email-context-banner";
import { DuplicateWarningBanner } from "@/components/duplicate-warning-banner";
import { TotalMismatchBanner } from "@/components/total-mismatch-banner";
import { toast } from "sonner";
import { updateInvoice } from "@/lib/api-client";
import type { Invoice, InvoiceWithLineItems, InvoiceLineItem } from "@/types/database";

interface InvoiceReviewClientProps {
  invoice: InvoiceWithLineItems;
  pdfUrl: string | null;
}

export function InvoiceReviewClient({ invoice: initialInvoice, pdfUrl }: InvoiceReviewClientProps) {
  const router = useRouter();
  const [invoice, setInvoice] = useState<InvoiceWithLineItems>(initialInvoice);

  // Sync server data into local state after router.refresh() completes.
  // Optimistic updates (handleApprove, etc.) provide immediate feedback;
  // this effect reconciles with the authoritative server response.
  useEffect(() => {
    setInvoice(initialInvoice);
  }, [initialInvoice.updated_at]);

  const handleMetadataSave = useCallback(
    (updated: Invoice) => {
      setInvoice((prev) => ({ ...prev, ...updated }));
    },
    []
  );

  const handleLineItemsUpdate = useCallback(
    async (items: InvoiceLineItem[]) => {
      try {
        await updateInvoice(invoice.id, {
          metadata: {
            ...invoice.metadata,
            line_items_edited: true,
          },
        } as Partial<Invoice>);
        setInvoice((prev) => ({ ...prev, line_items: items }));
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to update line items";
        toast.error(message);
      }
    },
    [invoice.id, invoice.metadata]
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

  // No-op: router.refresh() in the actions bar triggers a server re-render,
  // and the useEffect above syncs the new data (including duplicate_group) into state.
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
        />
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
            onSave={handleMetadataSave}
          />
          <LineItemsTable
            lineItems={invoice.line_items}
            onUpdate={handleLineItemsUpdate}
          />
        </div>
      </div>
    </>
  );
}
