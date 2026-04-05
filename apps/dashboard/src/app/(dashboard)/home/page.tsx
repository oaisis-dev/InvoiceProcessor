import { currentUser } from "@clerk/nextjs/server";
import { Activity } from "lucide-react";
import {
  GlassCard,
  GlassCardHeader,
  GlassCardContent,
} from "@/components/ui/glass-card";
import { SectionReveal } from "@/components/ui/section-reveal";
import { ProcessingLineChart } from "@/components/charts/processing-line-chart";
import {
  getDashboardStats,
  getPriorityInvoices,
} from "@/lib/queries/invoices";
import {
  getSpendByPeriod,
  getSpendByVendor,
  getProcessingMetrics,
} from "@/lib/queries/analytics";
import { DEFAULT_RANGE, resolveRange } from "@/lib/date-range";
import type { DateRangePreset } from "@/types/analytics";

// Dashboard components
import { HomeGreeting } from "@/components/dashboard/home-greeting";
import { AskAnythingInput } from "@/components/dashboard/ask-anything-input";
import { NotificationTicker } from "@/components/dashboard/notification-ticker";
import { DashboardSearchBar } from "@/components/dashboard/dashboard-search-bar";
import { GreetingCard } from "@/components/dashboard/greeting-card";
import { StatsGridEnhanced } from "@/components/dashboard/stats-grid-enhanced";
import { DuplicateAlertInline } from "@/components/dashboard/duplicate-alert-inline";
import { RecentInvoicesTable } from "@/components/dashboard/recent-invoices-table";
import { ActivityFeed } from "@/components/dashboard/activity-feed";
import { SpendBreakdownCard } from "@/components/dashboard/spend-breakdown-card";
import { VendorTrendsTable } from "@/components/dashboard/vendor-trends-table";
import { RightRail } from "@/components/dashboard/right-rail";
import { RightRailCalendar } from "@/components/dashboard/right-rail-calendar";
import { RightRailTasks } from "@/components/dashboard/right-rail-tasks";
import { RightRailProcessed } from "@/components/dashboard/right-rail-processed";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const VALID_RANGES = new Set<string>(["7d", "30d", "90d", "12m"]);

function parseRange(raw: string | string[] | undefined): DateRangePreset {
  if (typeof raw === "string" && VALID_RANGES.has(raw)) {
    return raw as DateRangePreset;
  }
  return DEFAULT_RANGE;
}

// ---------------------------------------------------------------------------
// Page component (Server Component)
// ---------------------------------------------------------------------------

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const range = parseRange(params.range);
  const { interval, startDate, endDate } = resolveRange(range);

  const [stats, recentInvoices, spendByPeriod, spendByVendor, processingMetrics, user] =
    await Promise.all([
      getDashboardStats(),
      getPriorityInvoices(10),
      getSpendByPeriod(interval, startDate, endDate),
      getSpendByVendor(startDate, endDate, 10),
      getProcessingMetrics(interval, startDate, endDate),
      currentUser(),
    ]);

  const userName = user?.firstName ?? user?.fullName ?? "there";

  // Derive filtered lists for right rail
  const pendingInvoices = recentInvoices.filter(
    (i) => i.status === "ready_for_review"
  );
  const processedInvoices = recentInvoices.filter(
    (i) => i.status === "approved" || i.status === "exported"
  );

  return (
    <div className="flex gap-6">
      {/* ── Center Column ─────────────────────────── */}
      <div className="flex min-w-0 flex-1 flex-col gap-5">
        {/* Greeting hero — Hedvig serif greeting + ask-anything + notification ticker */}
        <SectionReveal>
          <div className="flex flex-col gap-4">
            <HomeGreeting firstName={user?.firstName ?? null} />
            <AskAnythingInput />
            <NotificationTicker />
          </div>
        </SectionReveal>

        {/* Search Bar */}
        <SectionReveal delay={0.01}>
          <DashboardSearchBar />
        </SectionReveal>

        {/* Greeting Card */}
        <SectionReveal delay={0.02}>
          <GreetingCard
            userName={userName}
            pendingCount={stats.pending}
            processingCount={stats.queued}
          />
        </SectionReveal>

        {/* Stats Grid */}
        <SectionReveal delay={0.04}>
          <StatsGridEnhanced
            stats={stats}
            processingMetrics={processingMetrics}
          />
        </SectionReveal>

        {/* Duplicate Alert (inline) */}
        {stats.suspected_duplicates > 0 && (
          <SectionReveal delay={0.05}>
            <DuplicateAlertInline count={stats.suspected_duplicates} />
          </SectionReveal>
        )}

        {/* Recent Invoices Table */}
        <SectionReveal delay={0.06}>
          <RecentInvoicesTable invoices={recentInvoices} />
        </SectionReveal>

        {/* Activity Feed + Spend Chart */}
        <SectionReveal delay={0.08}>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ActivityFeed invoices={recentInvoices} />
            <SpendBreakdownCard
              data={spendByPeriod}
              interval={interval}
              currentRange={range}
            />
          </div>
        </SectionReveal>

        {/* Vendor Trends + Processing Chart */}
        <SectionReveal delay={0.1}>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <VendorTrendsTable data={spendByVendor} />
            <GlassCard>
              <GlassCardHeader>
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 items-center justify-center rounded-[10px] bg-[var(--primary)]/8">
                    <Activity className="size-4 text-[var(--primary)]" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                      Processing
                    </h2>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Volume and performance
                    </p>
                  </div>
                </div>
              </GlassCardHeader>
              <GlassCardContent>
                <ProcessingLineChart
                  data={processingMetrics}
                  interval={interval}
                />
              </GlassCardContent>
            </GlassCard>
          </div>
        </SectionReveal>
      </div>

      {/* ── Right Rail ────────────────────────────── */}
      <div className="hidden xl:block">
        <RightRail>
          <SectionReveal delay={0.03}>
            <RightRailCalendar recentUploads={recentInvoices} />
          </SectionReveal>
          <SectionReveal delay={0.06}>
            <RightRailTasks invoices={pendingInvoices} />
          </SectionReveal>
          <SectionReveal delay={0.09}>
            <RightRailProcessed invoices={processedInvoices} />
          </SectionReveal>
        </RightRail>
      </div>
    </div>
  );
}
