import { Suspense } from "react";
import { getInvoices, getOrgConfigVersion } from "@/lib/queries/invoices";
import type { Invoice, InvoiceStatus, InvoiceSource, DuplicateStatus } from "@/types/database";
import { INVOICE_STATUSES } from "@/lib/invoice/invoice-status";
import { InvoicesPageClient } from "./invoices-page-client";

const DEFAULT_PER_PAGE = 50;

function parseInvoiceStatus(
  value: string | string[] | undefined
): InvoiceStatus | undefined {
  if (typeof value !== "string") return undefined;
  if (INVOICE_STATUSES.includes(value as InvoiceStatus)) {
    return value as InvoiceStatus;
  }
  return undefined;
}

const TAB_STATUSES: Record<string, InvoiceStatus[]> = {
  drafts: ["uploaded", "queued", "processing", "ready_for_review"],
  history: ["approved", "exported", "failed", "cancelled"],
};

async function InvoicesContent({
  searchParams,
}: {
  searchParams: { [key: string]: string | string[] | undefined };
}) {
  const params = searchParams;

  // If a tab is specified, use its status filter for the server query
  const tab = typeof params.tab === "string" ? params.tab : undefined;
  const tabStatuses = tab ? TAB_STATUSES[tab] : undefined;
  const status = parseInvoiceStatus(params.status);
  const source = typeof params.source === "string"
    ? (params.source as InvoiceSource | "all")
    : undefined;
  const search = typeof params.search === "string" ? params.search : undefined;
  const duplicateStatus = typeof params.duplicateStatus === "string"
    ? (params.duplicateStatus as DuplicateStatus)
    : undefined;
  const page = typeof params.page === "string" ? Math.max(1, parseInt(params.page, 10) || 1) : 1;
  const perPage = typeof params.limit === "string"
    ? Math.max(1, Math.min(100, parseInt(params.limit, 10) || DEFAULT_PER_PAGE))
    : DEFAULT_PER_PAGE;

  const isHistory = tab === "history";

  const [{ data: invoices, count }, orgConfigVersion, allInvoicesResult] = await Promise.all([
    getInvoices({
      status,
      statuses: !status ? tabStatuses : undefined,
      source,
      search,
      duplicateStatus,
      page,
      perPage,
    }),
    getOrgConfigVersion(),
    // For the History tab's invoice filter dropdown, fetch all invoices
    isHistory
      ? getInvoices({ perPage: 200 })
      : Promise.resolve({ data: [] as Invoice[], count: 0 }),
  ]);

  const totalPages = Math.max(1, Math.ceil(count / perPage));

  return (
    <InvoicesPageClient
      invoices={invoices}
      totalCount={count}
      currentPage={page}
      totalPages={totalPages}
      perPage={perPage}
      orgConfigVersion={orgConfigVersion}
      allInvoices={isHistory ? allInvoicesResult.data : undefined}
    />
  );
}

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;

  return (
    <Suspense fallback={null}>
      <InvoicesContent searchParams={params} />
    </Suspense>
  );
}
