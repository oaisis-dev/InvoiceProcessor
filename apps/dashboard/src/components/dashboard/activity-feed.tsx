"use client";

import { CheckCircle2, AlertCircle, Loader2, Upload } from "lucide-react";
import {
  GlassCard,
  GlassCardHeader,
  GlassCardContent,
} from "@/components/ui/glass-card";
import { formatRelativeTime } from "@/lib/format";
import type { Invoice } from "@/types/database";

interface ActivityFeedProps {
  invoices: Invoice[];
}

function getActivityIcon(status: string) {
  switch (status) {
    case "approved":
    case "exported":
      return <CheckCircle2 className="size-4 text-[var(--success)]" />;
    case "failed":
    case "cancelled":
      return <AlertCircle className="size-4 text-[var(--error)]" />;
    case "processing":
    case "queued":
      return <Loader2 className="size-4 text-[var(--primary)]" />;
    default:
      return <Upload className="size-4 text-[var(--text-secondary)]" />;
  }
}

function getActivityLabel(invoice: Invoice): string {
  const name = invoice.invoice_number ?? invoice.original_filename;
  switch (invoice.status) {
    case "approved":
      return `${name} approved`;
    case "exported":
      return `${name} exported`;
    case "failed":
      return `${name} failed processing`;
    case "cancelled":
      return `${name} cancelled`;
    case "processing":
      return `${name} is processing`;
    case "queued":
      return `${name} queued`;
    case "ready_for_review":
      return `${name} ready for review`;
    default:
      return `${name} uploaded`;
  }
}

export function ActivityFeed({ invoices }: ActivityFeedProps) {
  const activities = invoices.slice(0, 6);

  return (
    <GlassCard>
      <GlassCardHeader>
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
            Recent Activity
          </h2>
          <span className="text-[12px] text-[var(--text-secondary)]">
            Last 7 days
          </span>
        </div>
      </GlassCardHeader>
      <GlassCardContent>
        {activities.length === 0 ? (
          <p className="py-4 text-center text-[13px] text-[var(--text-secondary)]">
            No recent activity
          </p>
        ) : (
          <div className="flex flex-col">
            {activities.map((invoice, index) => (
              <div
                key={invoice.id}
                className="flex items-start gap-3 py-3"
                style={{
                  borderBottom:
                    index < activities.length - 1
                      ? "1px solid var(--border-table)"
                      : "none",
                }}
              >
                <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--dashboard-panel-muted)]">
                  {getActivityIcon(invoice.status)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                    {getActivityLabel(invoice)}
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    {invoice.vendor_name ?? "Unknown vendor"}
                  </p>
                </div>
                <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">
                  {formatRelativeTime(invoice.updated_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </GlassCardContent>
    </GlassCard>
  );
}
