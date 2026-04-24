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
  getInvoiceValueThisMonth,
} from "@/lib/queries/home-data";

// Dashboard components
import { HomeGreeting } from "@/components/dashboard/home-greeting";
import { AskAnythingInput } from "@/components/dashboard/ask-anything-input";
import { NotificationTicker } from "@/components/dashboard/notification-ticker";
import { NeedsYourAttention } from "@/components/dashboard/needs-your-attention";
import { EmailIntakeCard, ManualUploadCard } from "@/components/dashboard/ingestion-cards";
import { ExcelTemplateCard } from "@/components/dashboard/excel-template-card";
import { RecentlyProcessedTable } from "@/components/dashboard/recently-processed-table";
import { InvoiceValueCard } from "@/components/dashboard/invoice-value-card";
import { WeekAtAGlance } from "@/components/dashboard/week-at-a-glance";

// ---------------------------------------------------------------------------
// Helpers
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

// ---------------------------------------------------------------------------
// Single async component — fetches ALL data in one parallel batch
// ---------------------------------------------------------------------------

async function DashboardContent() {
  const [
    firstName,
    notifications,
    priorityInvoices,
    template,
    recentInvoices,
    stats,
    emailAccounts,
    lastEmailSyncAt,
    invoiceValue,
  ] = await Promise.all([
    getUserFirstName(),
    getRecentNotifications(),
    getPriorityInvoices(10),
    getTemplateCoverage(),
    getRecentInvoices(20),
    getDashboardStats(),
    getEmailAccountSummary(),
    getLastEmailSync(),
    getInvoiceValueThisMonth(),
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
    <>
      <SectionReveal>
        <div className="flex flex-col gap-4">
          <HomeGreeting firstName={firstName} />
          <AskAnythingInput />
          <NotificationTicker initialData={notifications} />
        </div>
      </SectionReveal>

      {/* Row: Needs Attention (left) + Ingestion cards (right) */}
      <SectionReveal delay={0.02}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <NeedsYourAttention
              invoices={priorityInvoices}
              unmappedCount={template.fieldsUnmapped}
              maxRows={4}
              compact
            />
          </div>
          <div className="flex flex-col gap-4 lg:col-span-2">
            <EmailIntakeCard
              accounts={emailAccounts}
              weeklyCount={stats.email_invoices}
              lastSyncAt={lastEmailSyncAt}
            />
            <ManualUploadCard
              uploadedToday={manualUploadsToday.length}
              recentUploads={manualUploads}
            />
          </div>
        </div>
      </SectionReveal>

      {/* Row: Invoices Processed (left) + Excel Template (right) */}
      <SectionReveal delay={0.04}>
        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <InvoiceValueCard initialData={invoiceValue} />
          </div>
          <div className="lg:col-span-2">
            <ExcelTemplateCard
              filename={template.filename}
              fieldsMapped={template.fieldsMapped}
              fieldsUnmapped={template.fieldsUnmapped}
              coveragePercent={template.coveragePercent}
            />
          </div>
        </div>
      </SectionReveal>

      {/* Row: Recently Processed (left) + Week at a Glance (right) */}
      <SectionReveal delay={0.06}>
        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <RecentlyProcessedTable invoices={recentInvoices} />
          </div>
          <div className="flex lg:col-span-2">
            <WeekAtAGlance
              processed={stats.processed_today}
              approved={stats.approved}
              failed={stats.failed}
              pending={stats.pending}
              vertical
            />
          </div>
        </div>
      </SectionReveal>
    </>
  );
}

// ---------------------------------------------------------------------------
// Page — single Suspense boundary for all dashboard content
// ---------------------------------------------------------------------------

function DashboardSkeleton() {
  return (
    <>
      <div className="h-24 rounded-xl bg-muted/30 animate-pulse" />
      <div className="h-40 rounded-xl bg-muted/30 animate-pulse" />
      <div className="h-32 rounded-xl bg-muted/30 animate-pulse" />
      <div className="h-32 rounded-xl bg-muted/30 animate-pulse" />
      <div className="h-24 rounded-xl bg-muted/30 animate-pulse" />
      <div className="h-64 rounded-xl bg-muted/30 animate-pulse" />
    </>
  );
}

export default function DashboardPage() {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardContent />
      </Suspense>
    </div>
  );
}
