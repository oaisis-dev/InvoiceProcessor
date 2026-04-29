import Link from "next/link";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatRelativeTime } from "@/lib/format";
import { formatStatusLabel, statusToVariant } from "@/lib/invoice/invoice-status";
import type { Invoice } from "@/types/database";

interface RightRailProcessedProps {
  invoices: Invoice[];
}

export function RightRailProcessed({ invoices }: RightRailProcessedProps) {
  return (
    <GlassCard className="p-4">
      {/* Header */}
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
          Recently Processed
        </h3>
        <Link
          href="/invoices"
          className="text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
        >
          View all
        </Link>
      </div>

      {invoices.length === 0 ? (
        <p className="py-3 text-center text-[12px] text-[var(--text-secondary)]">
          No recent activity
        </p>
      ) : (
        <div className="space-y-1">
          {invoices.map((invoice) => (
            <Link
              key={invoice.id}
              href={`/invoices/review?id=${invoice.id}`}
              className="flex items-center gap-2 rounded-[8px] py-2 transition-colors hover:bg-[var(--primary)]/3"
            >
              <span
                className="size-1.5 shrink-0 rounded-full bg-[var(--success)]"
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
              <StatusBadge variant={statusToVariant(invoice.status)}>
                {formatStatusLabel(invoice.status)}
              </StatusBadge>
            </Link>
          ))}
        </div>
      )}
    </GlassCard>
  );
}
