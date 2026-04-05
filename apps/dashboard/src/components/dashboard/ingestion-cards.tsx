import Link from "next/link";
import { Mail, Upload, Plus, ArrowRight } from "lucide-react";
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
          <div className="flex size-9 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600">
            <Mail className="size-4" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-[15px] font-semibold text-foreground">
              Email intake
            </h3>
            <p className="text-xs text-muted-foreground">
              Passive automated ingestion
            </p>
          </div>
        </div>
      </div>

      <div className="mt-5 space-y-3 text-sm">
        {connected === 0 ? (
          <p className="text-muted-foreground">No accounts connected yet.</p>
        ) : (
          <>
            <dl className="flex flex-wrap gap-x-4 gap-y-1">
              {accounts.map((a) => (
                <div key={a.provider} className="flex items-baseline gap-1">
                  <dt className="font-medium tabular-nums text-foreground">
                    {a.count}
                  </dt>
                  <dd className="text-muted-foreground">
                    {providerLabel(a.provider)}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="flex items-baseline gap-1 text-muted-foreground">
              <span className="font-medium tabular-nums text-foreground">
                {weeklyCount}
              </span>
              <span>{weeklyCount === 1 ? "invoice" : "invoices"} pulled this week</span>
            </div>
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
          className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:border-foreground/30 transition-colors"
        >
          Manage connections
          <ArrowRight className="size-3" aria-hidden="true" />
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
          <div className="flex size-9 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
            <Upload className="size-4" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-[15px] font-semibold text-foreground">
              Manual uploads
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
                href={`/invoices/${inv.id}`}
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
          <Plus className="size-3" aria-hidden="true" />
          Upload invoice
        </Link>
      </div>
    </article>
  );
}
