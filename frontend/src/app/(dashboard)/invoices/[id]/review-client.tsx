"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { PdfViewer } from "@/components/pdf-viewer";
import { InvoiceMetadataForm } from "@/components/invoice-metadata-form";
import { LineItemsTable } from "@/components/line-items-table";
import { InvoiceActionsBar } from "@/components/invoice-actions-bar";
import { EmailContextBanner } from "@/components/email-context-banner";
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
    setInvoice((prev) => ({ ...prev, status: "queued", error_message: null }));
  }, []);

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
        />
      </div>

      {/* Email context banner — only shown for email-sourced invoices */}
      {invoice.source === "email" && invoice.email_context && (
        <EmailContextBanner
          fromEmail={invoice.email_context.from_email}
          subject={invoice.email_context.subject}
          receivedAt={invoice.email_context.received_at}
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
