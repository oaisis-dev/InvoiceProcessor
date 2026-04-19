import { Suspense } from "react";
import { auth } from "@clerk/nextjs/server";
import { SectionReveal } from "@/components/ui/section-reveal";
import {
  getDashboardStats,
  getPriorityInvoices,
  getRecentInvoices,
} from "@/lib/queries/invoices";
import { createAdminClient } from "@/lib/supabase/admin";
import type { UserNotification } from "@/types/notifications";
import {
  getEmailAccountSummary,
  getLastEmailSync,
  getTemplateCoverage,
  getLastExport,
} from "@/lib/queries/home-data";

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
    const { getCurrentAppUser } = await import("@/lib/queries/settings");
    const user = await getCurrentAppUser();
    if (!user) return [];
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("user_notifications")
      .select("*")
      .eq("org_id", user.org_id)
      .eq("recipient_user_id", user.id)
      .is("dismissed_at", null)
      .order("created_at", { ascending: false })
      .limit(20);
    return (data ?? []) as UserNotification[];
  } catch {
    return [];
  }
}

async function getUserFirstName(): Promise<string | null> {
  try {
    const { userId } = await auth();
    if (!userId) return null;
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("users")
      .select("display_name")
      .or(
        `external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`,
      )
      .maybeSingle();
    const name = data?.display_name as string | null;
    return name?.split(" ")[0] ?? null;
  } catch {
    return null;
  }
}

async function GreetingSection() {
  const [firstName, notifications] = await Promise.all([
    getUserFirstName(),
    getRecentNotifications(),
  ]);
  return (
    <SectionReveal>
      <div className="flex flex-col gap-4">
        <HomeGreeting firstName={firstName} />
        <AskAnythingInput />
        <NotificationTicker initialData={notifications} />
      </div>
    </SectionReveal>
  );
}

async function AttentionSection() {
  const [priorityInvoices, template] = await Promise.all([
    getPriorityInvoices(10),
    getTemplateCoverage(),
  ]);
  const unmappedFieldsCount = template.fieldsUnmapped;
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
  const [recentInvoices, stats, emailAccounts, lastEmailSyncAt] =
    await Promise.all([
      getRecentInvoices(20),
      getDashboardStats(),
      getEmailAccountSummary(),
      getLastEmailSync(),
    ]);

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const manualUploadsToday = recentInvoices.filter(
    (i) =>
      i.source === "web_upload" &&
      new Date(i.uploaded_at).getTime() >= startOfDay.getTime(),
  );
  const manualUploads = recentInvoices.filter((i) => i.source === "web_upload");

  return (
    <SectionReveal delay={0.04}>
      <IngestionCards
        emailAccounts={emailAccounts}
        emailInvoicesThisWeek={stats.email_invoices}
        lastSyncAt={lastEmailSyncAt}
        uploadedToday={manualUploadsToday.length}
        recentUploads={manualUploads}
      />
    </SectionReveal>
  );
}

async function StatsAndTableSection() {
  const [stats, recentInvoices, template, lastExport] = await Promise.all([
    getDashboardStats(),
    getRecentInvoices(20),
    getTemplateCoverage(),
    getLastExport(),
  ]);

  return (
    <>
      <SectionReveal delay={0.06}>
        <ExcelTemplateCard
          filename={template.filename}
          fieldsMapped={template.fieldsMapped}
          fieldsUnmapped={template.fieldsUnmapped}
          coveragePercent={template.coveragePercent}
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

function SectionSkeleton({ height = "h-32" }: { height?: string }) {
  return <div className={`${height} rounded-xl bg-muted/30 animate-pulse`} />;
}

export default function DashboardPage() {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Suspense fallback={<SectionSkeleton height="h-24" />}>
        <GreetingSection />
      </Suspense>

      <Suspense fallback={<SectionSkeleton height="h-40" />}>
        <AttentionSection />
      </Suspense>

      <Suspense fallback={<SectionSkeleton />}>
        <IngestionSection />
      </Suspense>

      <Suspense fallback={<SectionSkeleton height="h-64" />}>
        <StatsAndTableSection />
      </Suspense>
    </div>
  );
}
