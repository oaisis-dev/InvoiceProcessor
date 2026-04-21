import { TrendingUp, TrendingDown } from "lucide-react";
import { cn } from "@/lib/utils";

type ChangeDirection = "up" | "down" | "flat";

interface StatCardProps {
  label: string;
  value: string | number;
  change?: string | null;
  changeDirection?: ChangeDirection;
  headline: string;
  subtext: string;
}

function StatCard({
  label,
  value,
  change,
  changeDirection = "flat",
  headline,
  subtext,
}: StatCardProps) {
  const TrendIcon =
    changeDirection === "down" ? TrendingDown : TrendingUp;

  return (
    <article className="flex h-full flex-col rounded-lg border border-border bg-card px-4 py-3.5 shadow-sm">
      {/* Top row: label + trend badge */}
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">{label}</span>
        {change && (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-0.5 rounded-full border border-border bg-background px-1.5 py-px text-[10px] font-medium tabular-nums",
              changeDirection === "up" && "text-emerald-600",
              changeDirection === "down" && "text-red-600",
              changeDirection === "flat" && "text-muted-foreground",
            )}
          >
            <TrendIcon className="size-2.5" strokeWidth={2.75} aria-hidden="true" />
            {change}
          </span>
        )}
      </div>

      {/* Metric — primary focal point */}
      <div className="mt-1.5 text-2xl font-semibold tabular-nums leading-none text-foreground">
        {value}
      </div>

      {/* Headline + subtext */}
      <div className="mt-3 space-y-0.5">
        <div className="flex items-center gap-1 text-xs font-medium text-foreground">
          <span className="truncate">{headline}</span>
          <TrendIcon className="size-3 shrink-0" strokeWidth={2.75} aria-hidden="true" />
        </div>
        <p className="truncate text-[11px] text-muted-foreground">{subtext}</p>
      </div>
    </article>
  );
}

interface WeekAtAGlanceProps {
  processed: number;
  approved: number;
  failed: number;
  pending: number;
  /** Render as a vertical stack (for sidebar placement) instead of a horizontal grid. */
  vertical?: boolean;
}

export function WeekAtAGlance({
  processed,
  approved,
  failed,
  pending,
  vertical = false,
}: WeekAtAGlanceProps) {
  // Derive approval rate for a richer "Approved" headline.
  const totalDecisioned = approved + failed;
  const approvalRate =
    totalDecisioned > 0
      ? Math.round((approved / totalDecisioned) * 100)
      : null;

  const cards = (
    <>
      <StatCard
        label="Processed today"
        value={processed}
        change={processed > 0 ? `${processed}` : null}
        changeDirection={processed > 0 ? "up" : "flat"}
        headline={processed > 0 ? "Pipeline active" : "No invoices today yet"}
        subtext={
          processed > 0
            ? "Invoices cleared OCR and extraction"
            : "Upload or wait for email intake"
        }
      />
      <StatCard
        label="Approved"
        value={approved}
        change={approvalRate != null ? `${approvalRate}%` : null}
        changeDirection={
          approvalRate == null
            ? "flat"
            : approvalRate >= 80
              ? "up"
              : approvalRate >= 50
                ? "flat"
                : "down"
        }
        headline={
          approvalRate == null
            ? "Awaiting decisions"
            : approvalRate >= 80
              ? "High approval rate"
              : approvalRate >= 50
                ? "Moderate approval rate"
                : "Review quality extraction"
        }
        subtext={
          approvalRate == null
            ? "No invoices decisioned yet"
            : `${approvalRate}% of decisioned invoices approved`
        }
      />
      <StatCard
        label="Failed"
        value={failed}
        change={failed > 0 ? `${failed}` : null}
        changeDirection={failed > 0 ? "down" : "flat"}
        headline={failed > 0 ? "Needs attention" : "No failures"}
        subtext={
          failed > 0
            ? "Extraction or validation errors to review"
            : "Pipeline is healthy"
        }
      />
      <StatCard
        label="Pending review"
        value={pending}
        change={pending > 0 ? `${pending}` : null}
        changeDirection={pending > 0 ? "up" : "flat"}
        headline={
          pending > 0 ? "Waiting for your review" : "Queue empty"
        }
        subtext={
          pending > 0
            ? "Invoices ready to approve or reject"
            : "Nothing pending right now"
        }
      />
    </>
  );

  return (
    <section
      aria-labelledby="week-glance-heading"
      className={cn(
        "flex w-full flex-col gap-3",
        vertical && "h-full",
      )}
    >
      <h2
        id="week-glance-heading"
        className="text-base font-semibold text-foreground"
      >
        This week at a glance
      </h2>
      <div
        className={
          vertical
            ? "grid flex-1 grid-cols-2 gap-3"
            : "grid grid-cols-2 gap-3 lg:grid-cols-4"
        }
      >
        {cards}
      </div>
    </section>
  );
}
