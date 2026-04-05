"use client";

import {
  AreaChart,
  Area,
  ResponsiveContainer,
} from "recharts";
import { ArrowUpRight, ArrowDownRight, TrendingUp, TrendingDown } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";

type TrendTone = "positive" | "negative" | "neutral" | "warning";

interface StatCardEnhancedProps {
  label: string;
  value: string;
  /** Bold one-line insight shown in the footer. */
  subtitle: string;
  /** Optional muted caption under the insight line. */
  caption?: string;
  icon?: React.ReactNode;
  sparklineData?: number[];
  showSparkline?: boolean;
  trend?: {
    value: number;
    direction: "up" | "down";
  };
  /** Controls the colour used for the trend pill + footer arrow. */
  trendTone?: TrendTone;
  sparklineColor?: string;
}

function toneColor(tone: TrendTone): string {
  switch (tone) {
    case "positive":
      return "var(--success)";
    case "negative":
      return "var(--error)";
    case "warning":
      return "var(--warning)";
    default:
      return "var(--text-secondary)";
  }
}

function formatTrendValue(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const sign = rounded > 0 ? "+" : "";
  return `${sign}${rounded}%`;
}

export function StatCardEnhanced({
  label,
  value,
  subtitle,
  caption,
  icon,
  sparklineData,
  showSparkline = false,
  trend,
  trendTone = "neutral",
  sparklineColor = "var(--text-secondary)",
}: StatCardEnhancedProps) {
  const chartData = sparklineData?.map((v, i) => ({ i, v }));
  const TrendIcon = trend?.direction === "up" ? TrendingUp : TrendingDown;
  const FooterArrow = trend?.direction === "down" ? ArrowDownRight : ArrowUpRight;
  const pillColor = toneColor(trendTone);

  return (
    <GlassCard className="relative overflow-hidden p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <span className="text-[12px] font-medium text-[var(--text-secondary)]">
            {label}
          </span>
          <span className="text-3xl font-bold leading-none tracking-tight text-[var(--text-primary)]">
            {value}
          </span>
        </div>
        {trend && (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
            style={{
              color: pillColor,
              borderColor: pillColor,
            }}
          >
            <TrendIcon className="size-3" aria-hidden="true" />
            {formatTrendValue(trend.value)}
          </span>
        )}
      </div>

      <div className="mt-6 flex flex-col gap-1">
        <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--text-primary)]">
          {subtitle}
          {trend && (
            <FooterArrow
              className="size-3.5"
              style={{ color: pillColor }}
              aria-hidden="true"
            />
          )}
        </span>
        {caption && (
          <span className="text-[12px] text-[var(--text-secondary)]">
            {caption}
          </span>
        )}
      </div>

      {icon && (
        <div className="pointer-events-none absolute right-4 top-14 opacity-10">
          {icon}
        </div>
      )}

      {showSparkline && chartData && chartData.length > 1 && (
        <div className="absolute bottom-0 left-0 right-0 h-12 opacity-40">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={`spark-${label.replace(/\s/g, "")}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={sparklineColor} stopOpacity={0.3} />
                  <stop offset="100%" stopColor={sparklineColor} stopOpacity={0} />
                </linearGradient>
              </defs>
              <Area
                type="monotone"
                dataKey="v"
                stroke={sparklineColor}
                strokeWidth={1.5}
                fill={`url(#spark-${label.replace(/\s/g, "")})`}
                dot={false}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </GlassCard>
  );
}
