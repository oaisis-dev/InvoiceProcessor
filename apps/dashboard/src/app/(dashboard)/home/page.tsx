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
import { RecentlyProcessedTable } from "@/components/dashboard/recently-processed-table";
import { ExportCtaSection } from "@/components/dashboard/export-cta-section";
import { WeekAtAGlance } from "@/components/dashboard/week-at-a-glance";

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
    <div className="flex min-w-0 flex-col gap-6">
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

        {/* 4. This week at a glance — quick stat tiles */}
        <SectionReveal delay={0.08}>
          <WeekAtAGlance
            processed={stats.processed_today}
            approved={stats.approved}
            failed={stats.failed}
            pending={stats.pending}
          />
        </SectionReveal>

        {/* 5. Recently processed — invoice table with filter tabs */}
        <SectionReveal delay={0.1}>
          <RecentlyProcessedTable invoices={recentInvoices} />
        </SectionReveal>

      {/* 6. Export CTA — approved invoices ready */}
      <SectionReveal delay={0.12}>
        <ExportCtaSection
          approvedReady={stats.approved}
          lastExport={lastExport}
        />
      </SectionReveal>
    </div>
  );
}
