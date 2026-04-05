import Link from "next/link";
import { Download, Calendar, FileSpreadsheet } from "lucide-react";

interface ExportHistoryEntry {
  date: string; // ISO
  count: number;
  filename: string;
}

interface ExportCtaSectionProps {
  approvedReady: number;
  lastExport?: ExportHistoryEntry | null;
}

export function ExportCtaSection({
  approvedReady,
  lastExport,
}: ExportCtaSectionProps) {
  const disabled = approvedReady === 0;

  return (
    <section
      aria-labelledby="export-heading"
      className="rounded-xl border border-border bg-card shadow-sm"
    >
      <div className="flex flex-col gap-4 p-6 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-foreground text-background">
            <Download className="size-5" aria-hidden="true" />
          </div>
          <div>
            <h2
              id="export-heading"
              className="text-lg font-semibold text-foreground"
            >
              Export to Excel
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              <span className="font-semibold tabular-nums text-foreground">
                {approvedReady}
              </span>{" "}
              approved {approvedReady === 1 ? "invoice" : "invoices"} ready to
              export
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Link
            href={
              disabled
                ? "#"
                : "/invoices?status=approved&action=export-week"
            }
            aria-disabled={disabled}
            className={
              disabled
                ? "inline-flex items-center justify-center gap-1.5 rounded-md bg-muted px-4 py-2 text-sm font-medium text-muted-foreground pointer-events-none"
                : "inline-flex items-center justify-center gap-1.5 rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:bg-foreground/90 transition-colors"
            }
          >
            <Download className="size-4" aria-hidden="true" />
            Export this week
          </Link>
          <Link
            href={
              disabled
                ? "#"
                : "/invoices?status=approved&action=export-range"
            }
            aria-disabled={disabled}
            className={
              disabled
                ? "inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-background px-4 py-2 text-sm font-medium text-muted-foreground pointer-events-none"
                : "inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:border-foreground/30 transition-colors"
            }
          >
            <Calendar className="size-4" aria-hidden="true" />
            Export custom range
          </Link>
        </div>
      </div>

      {lastExport && (
        <div className="flex items-center gap-2 border-t border-border px-6 py-3 text-xs text-muted-foreground">
          <FileSpreadsheet className="size-3.5 shrink-0" aria-hidden="true" />
          <span>
            Last export:{" "}
            <span className="font-medium text-foreground/80">
              {new Date(lastExport.date).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
              })}
            </span>{" "}
            — {lastExport.count} {lastExport.count === 1 ? "invoice" : "invoices"}{" "}
            to{" "}
            <span className="font-mono text-foreground/80">
              {lastExport.filename}
            </span>
          </span>
        </div>
      )}
    </section>
  );
}
