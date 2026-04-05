import { currentUser } from "@clerk/nextjs/server";
import { SectionReveal } from "@/components/ui/section-reveal";
import {
  getDashboardStats,
  getPriorityInvoices,
  getRecentInvoices,
} from "@/lib/queries/invoices";

// Dashboard components
import { HomeGreeting } from "@/components/dashboard/home-greeting";
import { AskAnythingInput } from "@/components/dashboard/ask-anything-input";
import { NotificationTicker } from "@/components/dashboard/notification-ticker";
import { NeedsYourAttention } from "@/components/dashboard/needs-your-attention";
import { IngestionCards } from "@/components/dashboard/ingestion-cards";
import { ExcelTemplateCard } from "@/components/dashboard/excel-template-card";
import { RecentlyProcessedGrid } from "@/components/dashboard/recently-processed-grid";
import { ExportCtaSection } from "@/components/dashboard/export-cta-section";
import { WeekAtAGlance } from "@/components/dashboard/week-at-a-glance";
import { RightRail } from "@/components/dashboard/right-rail";
import { RightRailCalendar } from "@/components/dashboard/right-rail-calendar";
import { RightRailTasks } from "@/components/dashboard/right-rail-tasks";
import { RightRailProcessed } from "@/components/dashboard/right-rail-processed";

// ---------------------------------------------------------------------------
// Page component (Server Component)
// ---------------------------------------------------------------------------

export default async function DashboardPage() {
  const [stats, priorityInvoices, recentInvoices, user] = await Promise.all([
    getDashboardStats(),
    getPriorityInvoices(10),
    getRecentInvoices(20),
    currentUser(),
  ]);

  // Derive filtered lists
  const pendingInvoices = priorityInvoices.filter(
    (i) => i.status === "ready_for_review",
  );
  const processedInvoices = recentInvoices.filter(
    (i) => i.status === "approved" || i.status === "exported",
  );

  // Manual uploads: invoices uploaded today that came via web upload
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const manualUploadsToday = recentInvoices.filter(
    (i) =>
      i.source === "web_upload" &&
      new Date(i.uploaded_at).getTime() >= startOfDay.getTime(),
  );
  const manualUploads = recentInvoices.filter((i) => i.source === "web_upload");

  // TODO: wire real queries for these — stubbed with reasonable empty values
  // so the UI renders consistently even when data isn't available yet.
  const emailAccounts: {
    provider: "gmail" | "microsoft" | "imap";
    count: number;
  }[] = [];
  const emailInvoicesThisWeek = stats.email_invoices;
  const lastEmailSyncAt: string | null = null;
  const unmappedFieldsCount = 0;
  const templateFilename: string | null = null;
  const fieldsMapped = 0;
  const fieldsUnmapped = 0;
  const coveragePercent = 0;
  const lastExport: { date: string; count: number; filename: string } | null =
    null;

  return (
    <div className="flex gap-6">
      {/* ── Center Column ─────────────────────────── */}
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        {/* Greeting hero — greeting + ask-anything + notification ticker */}
        <SectionReveal>
          <div className="flex flex-col gap-4">
            <HomeGreeting firstName={user?.firstName ?? null} />
            <AskAnythingInput />
            <NotificationTicker />
          </div>
        </SectionReveal>

        {/* 1. Needs your attention — hero action surface */}
        <SectionReveal delay={0.02}>
          <NeedsYourAttention
            invoices={priorityInvoices}
            unmappedCount={unmappedFieldsCount}
          />
        </SectionReveal>

        {/* 2. Dual ingestion cards — Email intake + Manual uploads */}
        <SectionReveal delay={0.04}>
          <IngestionCards
            emailAccounts={emailAccounts}
            emailInvoicesThisWeek={emailInvoicesThisWeek}
            lastSyncAt={lastEmailSyncAt}
            uploadedToday={manualUploadsToday.length}
            recentUploads={manualUploads}
          />
        </SectionReveal>

        {/* 3. Excel template — customer schema */}
        <SectionReveal delay={0.06}>
          <ExcelTemplateCard
            filename={templateFilename}
            fieldsMapped={fieldsMapped}
            fieldsUnmapped={fieldsUnmapped}
            coveragePercent={coveragePercent}
          />
        </SectionReveal>

        {/* 4. Recently processed — compact invoice grid */}
        <SectionReveal delay={0.08}>
          <RecentlyProcessedGrid invoices={processedInvoices} />
        </SectionReveal>

        {/* 5. Export CTA — approved invoices ready */}
        <SectionReveal delay={0.1}>
          <ExportCtaSection
            approvedReady={stats.approved}
            lastExport={lastExport}
          />
        </SectionReveal>

        {/* 6. This week at a glance — demoted footer stats */}
        <SectionReveal delay={0.12}>
          <WeekAtAGlance
            processed={stats.processed_today}
            approved={stats.approved}
            failed={stats.failed}
            pending={stats.pending}
          />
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
