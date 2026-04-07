import Link from "next/link";
import { History } from "lucide-react";
import {
  GlassCard,
  GlassCardHeader,
  GlassCardContent,
} from "@/components/ui/glass-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ClickableTableRow } from "@/components/ui/clickable-table-row";
import { StatusBadge } from "@/components/ui/status-badge";
import { SourceBadge } from "@/components/invoice/source-badge";
import { EmptyState } from "@/components/common/empty-state";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/format";
import { formatStatusLabel, statusToVariant } from "@/lib/invoice/invoice-status";
import { getInvoices } from "@/lib/queries/invoices";
import { SectionReveal } from "@/components/ui/section-reveal";
import type { InvoiceStatus } from "@/types/database";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const COMPLETED_STATUSES: InvoiceStatus[] = [
  "approved",
  "exported",
  "failed",
  "cancelled",
];

const VALID_STATUSES = new Set<string>(COMPLETED_STATUSES.map(String));

function parseStatus(raw: string | string[] | undefined): InvoiceStatus | undefined {
  if (typeof raw === "string" && VALID_STATUSES.has(raw)) {
    return raw as InvoiceStatus;
  }
  return undefined;
}

function parsePage(raw: string | string[] | undefined): number {
  if (typeof raw === "string") {
    const n = parseInt(raw, 10);
    if (!isNaN(n) && n >= 1) return n;
  }
  return 1;
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const status = parseStatus(params.status);
  const page = parsePage(params.page);
  const search = typeof params.search === "string" ? params.search : undefined;

  // Fetch only completed/terminal invoices
  const { data: invoices, count } = await getInvoices({
    status: status ?? undefined,
    search,
    page,
    perPage: 25,
  });

  // Filter to only completed statuses if no specific status filter
  const displayInvoices = status
    ? invoices
    : invoices.filter((inv) =>
        COMPLETED_STATUSES.includes(inv.status)
      );

  const totalPages = Math.ceil((count ?? 0) / 25);

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <SectionReveal>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-[12px] bg-[var(--primary)]/8">
              <History className="size-5 text-[var(--primary)]" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
                Processing History
              </h1>
              <p className="text-[13px] text-[var(--text-secondary)]">
                All invoices that have been processed, approved, or exported
              </p>
            </div>
          </div>
        </div>
      </SectionReveal>

      {/* Status filter tabs */}
      <SectionReveal delay={0.02}>
        <div className="flex gap-2">
          <FilterTab href="/history" label="All" active={!status} />
          <FilterTab href="/history?status=approved" label="Approved" active={status === "approved"} />
          <FilterTab href="/history?status=exported" label="Exported" active={status === "exported"} />
          <FilterTab href="/history?status=failed" label="Failed" active={status === "failed"} />
          <FilterTab href="/history?status=cancelled" label="Cancelled" active={status === "cancelled"} />
        </div>
      </SectionReveal>

      {/* Table */}
      <SectionReveal delay={0.04}>
        {displayInvoices.length === 0 ? (
          <EmptyState
            icon={<History className="size-6 text-muted-foreground" />}
            title="No history yet"
            description="Processed invoices will appear here once they've been reviewed."
          />
        ) : (
          <GlassCard>
            <GlassCardHeader>
              <div className="flex items-center justify-between">
                <span className="text-[14px] text-[var(--text-secondary)]">
                  {count ?? displayInvoices.length} total results
                </span>
                {totalPages > 1 && (
                  <div className="flex items-center gap-2 text-[13px]">
                    {page > 1 && (
                      <Link
                        href={`/history?page=${page - 1}${status ? `&status=${status}` : ""}`}
                        className="text-[var(--primary)] hover:underline"
                      >
                        Previous
                      </Link>
                    )}
                    <span className="text-[var(--text-secondary)]">
                      Page {page} of {totalPages}
                    </span>
                    {page < totalPages && (
                      <Link
                        href={`/history?page=${page + 1}${status ? `&status=${status}` : ""}`}
                        className="text-[var(--primary)] hover:underline"
                      >
                        Next
                      </Link>
                    )}
                  </div>
                )}
              </div>
            </GlassCardHeader>
            <GlassCardContent>
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-[var(--border-table)] hover:bg-transparent">
                    <TableHead className="text-[13px] font-medium text-[var(--text-secondary)]">
                      Invoice
                    </TableHead>
                    <TableHead className="text-[13px] font-medium text-[var(--text-secondary)]">
                      Vendor
                    </TableHead>
                    <TableHead className="text-[13px] font-medium text-[var(--text-secondary)]">
                      Date
                    </TableHead>
                    <TableHead className="text-[13px] font-medium text-[var(--text-secondary)]">
                      Amount
                    </TableHead>
                    <TableHead className="text-[13px] font-medium text-[var(--text-secondary)]">
                      Status
                    </TableHead>
                    <TableHead className="text-[13px] font-medium text-[var(--text-secondary)]">
                      Source
                    </TableHead>
                    <TableHead className="text-[13px] font-medium text-[var(--text-secondary)]">
                      Processed
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayInvoices.map((invoice) => (
                    <ClickableTableRow
                      key={invoice.id}
                      href={`/invoices/${invoice.id}`}
                      className="border-b border-[var(--border-table)] hover:bg-[var(--primary)]/3"
                    >
                      <TableCell className="text-[13px] font-medium text-[var(--text-primary)]">
                        <Link href={`/invoices/${invoice.id}`} className="hover:underline">
                          {invoice.invoice_number ?? invoice.original_filename}
                        </Link>
                      </TableCell>
                      <TableCell className="text-[13px] text-[var(--text-primary)]">
                        {invoice.vendor_name ?? "\u2014"}
                      </TableCell>
                      <TableCell className="text-[13px] text-[var(--text-secondary)]">
                        {formatDate(invoice.invoice_date)}
                      </TableCell>
                      <TableCell className="text-[13px] font-medium text-[var(--text-primary)]">
                        {formatCurrency(invoice.total_amount)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge variant={statusToVariant(invoice.status)}>
                          {formatStatusLabel(invoice.status)}
                        </StatusBadge>
                      </TableCell>
                      <TableCell>
                        <SourceBadge source={invoice.source} />
                      </TableCell>
                      <TableCell className="text-[13px] text-[var(--text-secondary)]">
                        {formatDateTime(invoice.processed_at ?? invoice.updated_at)}
                      </TableCell>
                    </ClickableTableRow>
                  ))}
                </TableBody>
              </Table>
            </GlassCardContent>
          </GlassCard>
        )}
      </SectionReveal>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Filter tab
// ---------------------------------------------------------------------------

function FilterTab({
  href,
  label,
  active,
}: {
  href: string;
  label: string;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      className={`rounded-[8px] px-3 py-1.5 text-[13px] font-medium transition-colors ${
        active
          ? "bg-[var(--primary)] text-white"
          : "bg-[var(--dashboard-panel)] text-[var(--text-secondary)] border border-[var(--dashboard-hairline)] hover:text-[var(--text-primary)]"
      }`}
    >
      {label}
    </Link>
  );
}
