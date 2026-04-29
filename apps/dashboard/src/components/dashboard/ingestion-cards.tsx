import Link from "next/link";
import { MailOpen, CloudUpload, Plus, ArrowRight } from "lucide-react";
import type { Invoice } from "@/types/database";
import { formatRelativeTime } from "@/lib/format";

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
    <article className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <MailOpen className="size-4" strokeWidth={2.75} aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-[15px] font-semibold text-foreground">
              Email Intake
            </h3>
            <p className="text-xs text-muted-foreground">
              Email ingestion
            </p>
          </div>
        </div>
      </div>

      <div className="mt-5 space-y-2 text-sm">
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
              <p className="text-xs text-muted-foreground">
                Last sync {formatRelativeTime(lastSyncAt)}
              </p>
            )}
          </>
        )}
      </div>

      <div className="mt-auto pt-5">
        <Link
          href="/settings/email-accounts"
          className="inline-flex items-center gap-1 rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background hover:bg-foreground/90 transition-colors"
        >
          Manage connections
          <ArrowRight className="size-3" strokeWidth={2.75} aria-hidden="true" />
        </Link>
      </div>
    </article>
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
    <article className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <CloudUpload className="size-4" strokeWidth={2.75} aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-[15px] font-semibold text-foreground">
              Manual Uploads
            </h3>
            <p className="text-xs text-muted-foreground">
              Active drag & drop ingestion
            </p>
          </div>
        </div>
      </div>

      <div className="mt-5 flex items-baseline gap-1.5 text-sm">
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
                className="truncate text-foreground/80 hover:text-foreground transition-colors"
                title={inv.original_filename}
              >
                {inv.vendor_name ?? inv.original_filename}
              </Link>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {formatRelativeTime(inv.uploaded_at)}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto pt-5">
        <Link
          href="/upload"
          className="inline-flex items-center gap-1 rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background hover:bg-foreground/90 transition-colors"
        >
          <Plus className="size-3" strokeWidth={2.75} aria-hidden="true" />
          Upload invoice
        </Link>
      </div>
    </article>
  );
}
