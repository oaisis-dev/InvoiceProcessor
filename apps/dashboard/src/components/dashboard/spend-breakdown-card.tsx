"use client";

import { Suspense } from "react";
import { TrendingUp } from "lucide-react";
import {
  GlassCard,
  GlassCardHeader,
  GlassCardContent,
} from "@/components/ui/glass-card";
import { SpendAreaChart } from "@/components/charts/spend-area-chart";
import { DashboardDateFilter } from "@/components/dashboard/dashboard-date-filter";
import type { SpendByPeriod, DateRangePreset } from "@/types/analytics";

interface SpendBreakdownCardProps {
  data: SpendByPeriod[];
  interval: string;
  currentRange: DateRangePreset;
}

export function SpendBreakdownCard({
  data,
  interval,
  currentRange,
}: SpendBreakdownCardProps) {
  return (
    <GlassCard>
      <GlassCardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-[10px] bg-[var(--primary)]/8">
              <TrendingUp className="size-4 text-[var(--primary)]" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                Spend Trend
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Total approved spend
              </p>
            </div>
          </div>
          <Suspense>
            <DashboardDateFilter currentRange={currentRange} />
          </Suspense>
        </div>
      </GlassCardHeader>
      <GlassCardContent>
        <SpendAreaChart data={data} interval={interval} />
      </GlassCardContent>
    </GlassCard>
  );
}
