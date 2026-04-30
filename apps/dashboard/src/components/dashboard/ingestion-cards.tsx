import Link from "next/link";
import { MailOpen, CloudUpload, Plus, ArrowRight } from "lucide-react";
import type { Invoice } from "@/types/database";
import { formatRelativeTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  DashboardCard,
  DashboardCardBody,
  DashboardCardFooter,
} from "@/components/dashboard/dashboard-card";

interface EmailAccountSummary {
  provider: "gmail" | "microsoft" | "imap";
  count: number;
}

interface IngestionCardsProps {
  emailAccounts: EmailAccountSummary[];
  emailInvoicesThisWeek: number;
  lastSyncAt: string | null;
  uploadedToday: number;
  recentUploads: Invoice[];
}

function providerLabel(provider: EmailAccountSummary["provider"]): string {
  switch (provider) {
    case "gmail":
      return "Gmail";
    case "microsoft":
      return "Outlook";
    case "imap":
      return "IMAP";
  }
}

export function IngestionCards({
  emailAccounts,
  emailInvoicesThisWeek,
  lastSyncAt,
  uploadedToday,
  recentUploads,
}: IngestionCardsProps) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <EmailIntakeCard
        accounts={emailAccounts}
        weeklyCount={emailInvoicesThisWeek}
        lastSyncAt={lastSyncAt}
      />
      <ManualUploadCard
        uploadedToday={uploadedToday}
        recentUploads={recentUploads}
      />
    </div>
  );
}

export { EmailIntakeCard, ManualUploadCard };

function CardTitleRow({
  icon,
  title,
  subtitle,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
        {icon}
      </div>
      <div className="flex min-w-0 flex-col">
        <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
        <p className="text-xs text-muted-foreground">{subtitle}</p>
      </div>
    </div>
  );
}

function EmailIntakeCard({
  accounts,
  weeklyCount,
  lastSyncAt,
}: {
  accounts: EmailAccountSummary[];
  weeklyCount: number;
  lastSyncAt: string | null;
}) {
  const connected = accounts.reduce((sum, a) => sum + a.count, 0);

  return (
    <DashboardCard>
      <DashboardCardBody className="flex-1">
        <CardTitleRow
          icon={<MailOpen className="size-4" strokeWidth={2.75} aria-hidden="true" />}
          title="Email Intake"
          subtitle="Email ingestion"
        />

        <div className="mt-4 space-y-1.5 text-sm">
          {connected === 0 ? (
            <p className="text-muted-foreground">No accounts connected yet.</p>
          ) : (
            <>
              <p className="text-muted-foreground">
                <span className="font-medium text-foreground">{connected}</span>{" "}
                {connected === 1 ? "account" : "accounts"} connected
                {accounts.length > 0 && (
                  <span className="text-muted-foreground/70">
                    {" "}({accounts.map((a) => `${a.count} ${providerLabel(a.provider)}`).join(", ")})
                  </span>
                )}
              </p>
              <p className="text-muted-foreground">
                <span className="font-medium tabular-nums text-foreground">{weeklyCount}</span>{" "}
                {weeklyCount === 1 ? "invoice" : "invoices"} pulled this week
              </p>
              {lastSyncAt && (
                <p className="text-[11px] text-muted-foreground">
                  Last sync {formatRelativeTime(lastSyncAt)}
                </p>
              )}
            </>
          )}
        </div>
      </DashboardCardBody>

      <DashboardCardFooter>
        <Button asChild size="sm">
          <Link href="/settings/email-accounts">
            Manage connections
            <ArrowRight className="size-3" strokeWidth={2.75} aria-hidden="true" />
          </Link>
        </Button>
      </DashboardCardFooter>
    </DashboardCard>
  );
}

function ManualUploadCard({
  uploadedToday,
  recentUploads,
}: {
  uploadedToday: number;
  recentUploads: Invoice[];
}) {
  return (
    <DashboardCard>
      <DashboardCardBody className="flex-1">
        <CardTitleRow
          icon={<CloudUpload className="size-4" strokeWidth={2.75} aria-hidden="true" />}
          title="Manual Uploads"
          subtitle="Active drag & drop ingestion"
        />

        <div className="mt-4 flex items-baseline gap-1.5 text-sm">
          <span className="text-xl font-semibold tabular-nums text-foreground">
            {uploadedToday}
          </span>
          <span className="text-muted-foreground">uploaded today</span>
        </div>

        {recentUploads.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {recentUploads.slice(0, 3).map((inv) => (
              <li
                key={inv.id}
                className="flex items-center justify-between gap-3 text-xs"
              >
                <Link
                  href={`/invoices/review?id=${inv.id}`}
                  className="truncate text-foreground/80 transition-colors hover:text-foreground"
                  title={inv.original_filename}
                >
                  {inv.vendor_name ?? inv.original_filename}
                </Link>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {formatRelativeTime(inv.uploaded_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DashboardCardBody>

      <DashboardCardFooter>
        <Button asChild size="sm">
          <Link href="/upload">
            <Plus className="size-3" strokeWidth={2.75} aria-hidden="true" />
            Upload invoice
          </Link>
        </Button>
      </DashboardCardFooter>
    </DashboardCard>
  );
}
