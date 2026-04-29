import Link from "next/link";
import { Plus } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { formatCurrency, formatRelativeTime } from "@/lib/format";
import type { Invoice } from "@/types/database";

interface RightRailTasksProps {
  invoices: Invoice[];
}

export function RightRailTasks({ invoices }: RightRailTasksProps) {
  return (
    <GlassCard className="p-4">
      {/* Header */}
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
          Needs Your Review
        </h3>
        <Link
          href="/invoices?status=ready_for_review"
          className="flex size-6 items-center justify-center rounded-full bg-[var(--primary)] text-white transition-colors hover:bg-[var(--primary)]/90"
          aria-label="View all invoices to review"
        >
          <Plus className="size-3" />
        </Link>
      </div>

      {/* Task list */}
      {invoices.length === 0 ? (
        <p className="py-3 text-center text-[12px] text-[var(--text-secondary)]">
          All caught up
        </p>
      ) : (
        <div className="space-y-1">
          {/* Column headers */}
          <div className="flex items-center text-[10px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
            <span className="flex-1">Name</span>
            <span className="w-16 text-right">Amount</span>
          </div>
          {invoices.map((invoice) => (
            <Link
              key={invoice.id}
              href={`/invoices/review?id=${invoice.id}`}
              className="flex items-center gap-2 rounded-[8px] py-2 transition-colors hover:bg-[var(--primary)]/3"
            >
              <span
                className="size-1.5 shrink-0 rounded-full bg-[var(--warning)]"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                  {invoice.invoice_number ?? invoice.original_filename}
                </p>
                <p className="truncate text-[11px] text-[var(--text-secondary)]">
                  {invoice.vendor_name ?? "Unknown"} &middot;{" "}
                  {formatRelativeTime(invoice.updated_at)}
                </p>
              </div>
              <span className="shrink-0 text-[12px] font-medium text-[var(--text-primary)]">
                {formatCurrency(invoice.total_amount)}
              </span>
            </Link>
          ))}
        </div>
      )}
    </GlassCard>
  );
}
