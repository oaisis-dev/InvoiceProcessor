import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getInvoiceById } from "@/lib/queries/invoices";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { InvoiceReviewClient } from "./review-client";

/**
 * Map invoice status to StatusBadge variant.
 */
function statusToVariant(status: string): "success" | "warning" | "error" {
  switch (status) {
    case "approved":
    case "exported":
      return "success";
    case "failed":
    case "cancelled":
      return "error";
    default:
      return "warning";
  }
}

/**
 * Human-readable status labels.
 */
function formatStatusLabel(status: string): string {
  return status
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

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

  const invoice = await getInvoiceById(id);

  if (!invoice) {
    notFound();
  }

  const pdfUrl = invoice.stored_path
    ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/invoices/${invoice.stored_path}`
    : null;

  return (
    <div className="flex flex-col gap-6">
      {/* Header: back button, title, status, actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon-sm" asChild>
            <Link href="/invoices" aria-label="Back to invoices">
              <ArrowLeft className="size-4" />
            </Link>
          </Button>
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
            </div>
            <p className="text-sm text-muted-foreground">
              {invoice.vendor_name ?? "Unknown vendor"}
              {invoice.invoice_date && ` \u2014 ${formatDate(invoice.invoice_date)}`}
            </p>
          </div>
        </div>
        {/* Actions bar is rendered inside the client component */}
      </div>

      {/* Client-side interactive content */}
      <InvoiceReviewClient invoice={invoice} pdfUrl={pdfUrl} />
    </div>
  );
}
