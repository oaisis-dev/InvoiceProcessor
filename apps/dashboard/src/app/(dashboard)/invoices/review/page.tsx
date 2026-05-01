import { getInvoices, getInvoiceById } from "@/lib/queries/invoices";
import type { InvoiceStatus } from "@/types/database";
import { ReviewPageClient } from "./review-page-client";

// Statuses surfaced in the review-page sidebar. `approved` is included so
// reviewers can browse what they (or teammates) recently confirmed without
// leaving the review surface; the sidebar groups it into a separate
// (collapsed-by-default) "Approved" bucket. `exported` is intentionally
// excluded — those have moved on to downstream workflows.
const VISIBLE_STATUSES: InvoiceStatus[] = [
  "ready_for_review",
  "uploaded",
  "queued",
  "processing",
  "approved",
];

// Statuses that count as "still to review" — used to pick the initial
// selection so the page lands on actionable work, not on an approved row.
const REVIEWABLE_STATUSES = new Set<InvoiceStatus>([
  "ready_for_review",
  "uploaded",
  "queued",
  "processing",
]);

export default async function InvoiceReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const { id: selectedId } = await searchParams;

  // Fetch enough rows to cover both reviewable + recently-approved at the
  // same per-page budget. Bumping perPage modestly to make room for the
  // approved bucket without blowing past Supabase's row limits.
  const { data: invoices } = await getInvoices({
    statuses: VISIBLE_STATUSES,
    perPage: 200,
  });

  // Default selection prefers the first reviewable invoice (the user's
  // primary intent). Falls back to the first visible row when nothing is
  // pending, so opening the page with only approved rows still shows
  // something meaningful instead of an empty pane.
  const initialId =
    selectedId ??
    invoices.find((inv) => REVIEWABLE_STATUSES.has(inv.status))?.id ??
    invoices[0]?.id;
  const initialInvoice = initialId ? await getInvoiceById(initialId) : null;

  return (
    <ReviewPageClient
      initialInvoices={invoices}
      initialInvoice={initialInvoice}
      initialSelectedId={initialId ?? null}
    />
  );
}
