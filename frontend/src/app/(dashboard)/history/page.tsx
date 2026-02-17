import Link from "next/link";
import { History, Clock } from "lucide-react";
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
import { SourceBadge } from "@/components/source-badge";
import { EmptyState } from "@/components/empty-state";
import { getProcessingHistory } from "@/lib/queries/processing-history";
import { formatDateTime } from "@/lib/format";
import type {
  ProcessingJobStatus,
  ProcessingJobWithInvoice,
} from "@/types/database";
import { HistoryPagination } from "./pagination-client";
import { StatusFilter } from "./status-filter-client";
import { SectionReveal } from "@/components/ui/section-reveal";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const JOB_STATUS_LABELS: Record<ProcessingJobStatus, string> = {
  pending: "Pending",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
};

const JOB_STATUS_VARIANTS: Record<
  ProcessingJobStatus,
  "success" | "warning" | "error"
> = {
  pending: "warning",
  running: "warning",
  completed: "success",
  failed: "error",
};

/**
 * Compute a human-readable duration between two ISO timestamps.
 * Returns null when timestamps are missing.
 */
function formatDuration(
  startedAt: string | null,
  completedAt: string | null
): string {
  if (!startedAt) return "\u2014";
  if (!completedAt) return "In progress";

  const ms = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  if (ms < 0) return "\u2014";

  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}m ${remainingSeconds}s`;
}

const VALID_STATUSES: ProcessingJobStatus[] = [
  "pending",
  "running",
  "completed",
  "failed",
];

const PER_PAGE = 25;

// ---------------------------------------------------------------------------
// Table row
// ---------------------------------------------------------------------------

function HistoryRow({ job }: { job: ProcessingJobWithInvoice }) {
  return (
    <ClickableTableRow
      href={`/invoices/${job.invoice_id}`}
      className="border-b border-border-table hover:bg-primary-05"
    >
      <TableCell className="text-[14px] font-medium text-text-primary">
        <Link
          href={`/invoices/${job.invoice_id}`}
          className="hover:underline"
        >
          {job.invoice.invoice_number ?? job.invoice_id.slice(0, 8)}
        </Link>
      </TableCell>
      <TableCell className="text-[14px] text-text-primary">
        {job.invoice.vendor_name ?? "\u2014"}
      </TableCell>
      <TableCell className="text-[14px] text-text-secondary capitalize">
        {job.stage ?? "\u2014"}
      </TableCell>
      <TableCell>
        <StatusBadge variant={JOB_STATUS_VARIANTS[job.status]}>
          {JOB_STATUS_LABELS[job.status]}
        </StatusBadge>
      </TableCell>
      <TableCell className="text-[14px] text-text-secondary tabular-nums">
        {formatDuration(job.started_at, job.completed_at)}
      </TableCell>
      <TableCell className="text-[14px] text-text-secondary">
        {formatDateTime(job.created_at)}
      </TableCell>
      <TableCell>
        <SourceBadge source={job.invoice.source} />
      </TableCell>
    </ClickableTableRow>
  );
}

// ---------------------------------------------------------------------------
// Page component (Server Component)
// ---------------------------------------------------------------------------

export default async function ProcessingHistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;

  // Parse search params
  const rawStatus = typeof params.status === "string" ? params.status : undefined;
  const status =
    rawStatus && VALID_STATUSES.includes(rawStatus as ProcessingJobStatus)
      ? (rawStatus as ProcessingJobStatus)
      : undefined;
  const page = Math.max(
    1,
    typeof params.page === "string" ? parseInt(params.page, 10) || 1 : 1
  );
  const perPage = Math.min(
    100,
    Math.max(
      1,
      typeof params.limit === "string"
        ? parseInt(params.limit, 10) || PER_PAGE
        : PER_PAGE
    )
  );

  const { data: jobs, count } = await getProcessingHistory({
    status,
    page,
    perPage,
  });

  const totalPages = Math.max(1, Math.ceil(count / perPage));

  return (
    <div className="flex flex-col gap-6">
      {/* Page heading */}
      <SectionReveal>
        <h1 className="text-[24px] font-semibold leading-[32px] tracking-[0.07px] text-text-primary">
          Processing History
        </h1>
        <p className="mt-1 text-[14px] leading-[20px] tracking-[-0.15px] text-text-secondary text-pretty">
          View processing job history across all invoices
        </p>
      </SectionReveal>

      {/* Filter bar */}
      <SectionReveal delay={0.03}>
        <GlassCard className="p-[25px]">
          <div className="flex items-center gap-4">
            <StatusFilter
              currentStatus={status ?? null}
              statuses={VALID_STATUSES}
              labels={JOB_STATUS_LABELS}
            />
          </div>
        </GlassCard>
      </SectionReveal>

      {/* Data table */}
      {jobs.length === 0 ? (
        <EmptyState
          icon={<History className="size-6 text-muted-foreground" />}
          title="No processing history"
          description={
            status
              ? `No processing jobs found with status "${JOB_STATUS_LABELS[status]}". Try clearing the filter.`
              : "Processing jobs will appear here once invoices are submitted."
          }
          action={
            status
              ? { label: "Clear Filter", href: "/history" }
              : { label: "Upload Invoices", href: "/upload" }
          }
        />
      ) : (
        <SectionReveal delay={0.05}>
          <GlassCard>
          <GlassCardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock
                  className="size-5 text-text-secondary"
                  aria-hidden="true"
                />
                <span className="text-[14px] text-text-secondary">
                  {count.toLocaleString()} job{count === 1 ? "" : "s"} found
                </span>
              </div>
            </div>
          </GlassCardHeader>
          <GlassCardContent>
            <Table>
              <TableHeader>
                <TableRow className="border-b border-border-input hover:bg-transparent">
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Invoice
                  </TableHead>
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Vendor
                  </TableHead>
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Stage
                  </TableHead>
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Status
                  </TableHead>
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Duration
                  </TableHead>
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Started
                  </TableHead>
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Source
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((job) => (
                  <HistoryRow key={job.id} job={job} />
                ))}
              </TableBody>
            </Table>
          </GlassCardContent>
          </GlassCard>
        </SectionReveal>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <SectionReveal delay={0.06}>
          <div className="flex justify-center">
            <HistoryPagination currentPage={page} totalPages={totalPages} />
          </div>
        </SectionReveal>
      )}
    </div>
  );
}
