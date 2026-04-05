import {
  FileText,
  ClipboardCheck,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { StatCardEnhanced } from "./stat-card-enhanced";
import type { DashboardStats } from "@/types/database";
import type { ProcessingMetric } from "@/types/analytics";

interface StatsGridEnhancedProps {
  stats: DashboardStats;
  processingMetrics: ProcessingMetric[];
}

/**
 * Compute week-over-week percentage change from a series of daily counts.
 * Uses the last 14 points of `series` (if available); compares the sum of
 * the most recent 7 vs the previous 7.
 */
function weekOverWeekDelta(series: number[]): number {
  if (series.length < 2) return 0;
  const last = series.slice(-14);
  const mid = Math.floor(last.length / 2);
  const prev = last.slice(0, mid).reduce((s, n) => s + n, 0);
  const curr = last.slice(mid).reduce((s, n) => s + n, 0);
  if (prev === 0) return curr === 0 ? 0 : 100;
  return ((curr - prev) / prev) * 100;
}

function toTrend(delta: number): { value: number; direction: "up" | "down" } {
  return {
    value: delta,
    direction: delta >= 0 ? "up" : "down",
  };
}

export function StatsGridEnhanced({
  stats,
  processingMetrics,
}: StatsGridEnhancedProps) {
  const processedSeries = processingMetrics.map((m) => m.processed_count);
  const failedSeries = processingMetrics.map((m) => m.failed_count);

  const processedDelta = weekOverWeekDelta(processedSeries);
  const failedDelta = weekOverWeekDelta(failedSeries);

  // Approved trend approximates from processed volume (proxy for throughput).
  const approvedDelta = processedDelta;
  // Ready-for-review trend: treat failures as proxy for review backlog signal.
  const reviewDelta = failedDelta;
  // Processing (queue depth) reflected via processed throughput (neutral tone).
  const processingDelta = processedDelta;

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCardEnhanced
        label="Total Invoices"
        value={stats.total.toLocaleString()}
        subtitle={
          processedDelta >= 0
            ? "Trending up this week"
            : "Trending down this week"
        }
        caption="Invoices processed in the last 7 days"
        icon={<FileText className="size-8" aria-hidden="true" />}
        trend={toTrend(processedDelta)}
        trendTone={processedDelta >= 0 ? "positive" : "negative"}
      />
      <StatCardEnhanced
        label="Ready for Review"
        value={stats.pending.toLocaleString()}
        subtitle={
          reviewDelta >= 0
            ? "Backlog growing this week"
            : "Backlog shrinking this week"
        }
        caption="Invoices awaiting human review"
        icon={<ClipboardCheck className="size-8" aria-hidden="true" />}
        trend={toTrend(reviewDelta)}
        // "up is warning" — growing backlog is bad.
        trendTone={reviewDelta >= 0 ? "warning" : "positive"}
      />
      <StatCardEnhanced
        label="Processing"
        value={stats.queued.toLocaleString()}
        subtitle={
          processingDelta >= 0
            ? "Throughput up this week"
            : "Throughput down this week"
        }
        caption="Invoices currently in the pipeline"
        icon={<Loader2 className="size-8" aria-hidden="true" />}
        trend={toTrend(processingDelta)}
        trendTone="neutral"
      />
      <StatCardEnhanced
        label="Approved"
        value={stats.approved.toLocaleString()}
        subtitle={
          approvedDelta >= 0
            ? "Trending up this week"
            : "Trending down this week"
        }
        caption={`${stats.exported.toLocaleString()} exported to date`}
        icon={<CheckCircle2 className="size-8" aria-hidden="true" />}
        trend={toTrend(approvedDelta)}
        trendTone={approvedDelta >= 0 ? "positive" : "negative"}
      />
    </div>
  );
}
