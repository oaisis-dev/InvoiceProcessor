import { notFound } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { getInvoiceById, getOrgConfigVersion } from "@/lib/queries/invoices";
import { StatusBadge } from "@/components/ui/status-badge";
import { BackButton } from "@/components/back-button";
import { formatDate } from "@/lib/format";
import { formatStatusLabel, statusToVariant } from "@/lib/invoice-status";
import { getDocumentKind } from "@/lib/document-kind";
import { InvoiceReviewClient } from "./review-client";
import { InvoiceHistoryTimeline } from "@/components/invoice-history-timeline";
import { StaleConfigBanner } from "@/components/stale-config-banner";

export default async function InvoiceReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // Guard against non-UUID paths (e.g. pdf.worker.mjs) hitting this route
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(id)) {
    notFound();
  }

  const [invoice, orgConfigVersion] = await Promise.all([
    getInvoiceById(id),
    getOrgConfigVersion(),
  ]);

  if (!invoice) {
    notFound();
  }

  const isStaleConfig =
    invoice.normalization_status === "completed" &&
    invoice.normalized_with_config_version != null &&
    invoice.normalized_with_config_version < orgConfigVersion;

  const documentUrl = invoice.stored_path ? `/api/invoices/${id}/pdf` : null;
  const documentKind = getDocumentKind({
    storedPath: invoice.stored_path,
    originalFilename: invoice.original_filename,
  });

  return (
    <div className="flex flex-col gap-6">
      {/* Header: back button, title, status, actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <BackButton />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold text-foreground">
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
            <p className="text-sm text-muted-foreground">
              {invoice.vendor_name ?? "Unknown vendor"}
              {invoice.invoice_date && ` \u2014 ${formatDate(invoice.invoice_date)}`}
            </p>
          </div>
        </div>
        {/* Actions bar is rendered inside the client component */}
      </div>

      <StaleConfigBanner invoiceId={invoice.id} show={isStaleConfig} />

      {/* Client-side interactive content */}
      <InvoiceReviewClient
        key={`${invoice.id}:${invoice.updated_at}`}
        invoice={invoice}
        documentUrl={documentUrl}
        documentKind={documentKind}
      />
      <InvoiceHistoryTimeline invoiceId={invoice.id} />
    </div>
  );
}
