import { getInvoices, getInvoiceById } from "@/lib/queries/invoices";
import type { InvoiceStatus } from "@/types/database";
import { ReviewPageClient } from "./review-page-client";

const REVIEW_STATUSES: InvoiceStatus[] = [
  "ready_for_review",
  "uploaded",
  "queued",
  "processing",
];

export default async function InvoiceReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const { id: selectedId } = await searchParams;

  // Fetch invoices in reviewable statuses
  const { data: invoices } = await getInvoices({
    perPage: 100,
  });

  // Filter to reviewable statuses client-side (getInvoices only supports single status)
  const reviewableInvoices = invoices.filter((inv) =>
    REVIEW_STATUSES.includes(inv.status)
  );

  // Fetch full data for initially selected invoice
  const initialId = selectedId ?? reviewableInvoices[0]?.id;
  const initialInvoice = initialId ? await getInvoiceById(initialId) : null;

  return (
    <ReviewPageClient
      initialInvoices={reviewableInvoices}
      initialInvoice={initialInvoice}
      initialSelectedId={initialId ?? null}
    />
  );
}
