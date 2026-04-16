import { Suspense } from "react";
import { currentUser } from "@clerk/nextjs/server";
import { SectionReveal } from "@/components/ui/section-reveal";
import {
  getDashboardStats,
  getPriorityInvoices,
  getRecentInvoices,
} from "@/lib/queries/invoices";
import { createServerClient } from "@/lib/supabase/server";
import type { UserNotification } from "@/types/notifications";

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
// Async server components — each fetches its own data independently so
// Suspense can stream them as they resolve.
// ---------------------------------------------------------------------------

async function getRecentNotifications(): Promise<UserNotification[]> {
  try {
    const supabase = await createServerClient();
    const { data } = await supabase
      .from("user_notifications")
      .select("*")
      .is("dismissed_at", null)
      .order("created_at", { ascending: false })
      .limit(20);
    return (data ?? []) as UserNotification[];
  } catch {
    return [];
  }
}

async function GreetingSection() {
  const [user, notifications] = await Promise.all([
    currentUser(),
    getRecentNotifications(),
  ]);
  return (
    <SectionReveal>
      <div className="flex flex-col gap-4">
        <HomeGreeting firstName={user?.firstName ?? null} />
        <AskAnythingInput />
        <NotificationTicker initialData={notifications} />
      </div>
    </SectionReveal>
  );
}

async function AttentionSection() {
  const priorityInvoices = await getPriorityInvoices(10);
  const unmappedFieldsCount = 0;
  return (
    <SectionReveal delay={0.02}>
      <NeedsYourAttention
        invoices={priorityInvoices}
        unmappedCount={unmappedFieldsCount}
      />
    </SectionReveal>
  );
}

async function IngestionSection() {
  const recentInvoices = await getRecentInvoices(20);
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const manualUploadsToday = recentInvoices.filter(
    (i) =>
      i.source === "web_upload" &&
      new Date(i.uploaded_at).getTime() >= startOfDay.getTime(),
  );
  const manualUploads = recentInvoices.filter((i) => i.source === "web_upload");

  const stats = await getDashboardStats();
  const emailAccounts: {
    provider: "gmail" | "microsoft" | "imap";
    count: number;
  }[] = [];
  const emailInvoicesThisWeek = stats.email_invoices;
  const lastEmailSyncAt: string | null = null;

  return (
    <SectionReveal delay={0.04}>
      <IngestionCards
        emailAccounts={emailAccounts}
        emailInvoicesThisWeek={emailInvoicesThisWeek}
        lastSyncAt={lastEmailSyncAt}
        uploadedToday={manualUploadsToday.length}
        recentUploads={manualUploads}
      />
    </SectionReveal>
  );
}

async function StatsAndTableSection() {
  const [stats, recentInvoices] = await Promise.all([
    getDashboardStats(),
    getRecentInvoices(20),
  ]);

  const templateFilename: string | null = null;
  const fieldsMapped = 0;
  const fieldsUnmapped = 0;
  const coveragePercent = 0;
  const lastExport: { date: string; count: number; filename: string } | null =
    null;

  return (
    <>
      <SectionReveal delay={0.06}>
        <ExcelTemplateCard
          filename={templateFilename}
          fieldsMapped={fieldsMapped}
          fieldsUnmapped={fieldsUnmapped}
          coveragePercent={coveragePercent}
        />
      </SectionReveal>

      <SectionReveal delay={0.08}>
        <WeekAtAGlance
          processed={stats.processed_today}
          approved={stats.approved}
          failed={stats.failed}
          pending={stats.pending}
        />
      </SectionReveal>

      <SectionReveal delay={0.1}>
        <RecentlyProcessedTable invoices={recentInvoices} />
      </SectionReveal>

      <SectionReveal delay={0.12}>
        <ExportCtaSection
          approvedReady={stats.approved}
          lastExport={lastExport}
        />
      </SectionReveal>
    </>
  );
}

// ---------------------------------------------------------------------------
// Page component — renders the shell instantly, streams data sections
// ---------------------------------------------------------------------------

export default function DashboardPage() {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Suspense fallback={null}>
        <GreetingSection />
      </Suspense>

      <Suspense fallback={null}>
        <AttentionSection />
      </Suspense>

      <Suspense fallback={null}>
        <IngestionSection />
      </Suspense>

      <Suspense fallback={null}>
        <StatsAndTableSection />
      </Suspense>
    </div>
  );
}
