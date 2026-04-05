import Link from "next/link";
import { FileText, ArrowRight } from "lucide-react";
import type { Invoice } from "@/types/database";
import { formatCurrency, formatDate } from "@/lib/format";
import { formatStatusLabel, statusToVariant } from "@/lib/invoice-status";
import { StatusBadge } from "@/components/ui/status-badge";

interface RecentlyProcessedGridProps {
  invoices: Invoice[];
  maxItems?: number;
}

export function RecentlyProcessedGrid({
  invoices,
  maxItems = 8,
}: RecentlyProcessedGridProps) {
  const items = invoices.slice(0, maxItems);

  return (
    <section
      aria-labelledby="recently-processed-heading"
      className="flex flex-col gap-4"
    >
      <header className="flex items-end justify-between">
        <div>
          <h2
            id="recently-processed-heading"
            className="text-base font-semibold text-foreground"
          >
            Recently processed
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Click any invoice to open its review page
          </p>
        </div>
        <Link
          href="/invoices"
          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          View all
          <ArrowRight className="size-3" aria-hidden="true" />
        </Link>
      </header>

      {items.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((inv) => (
            <InvoiceCard key={inv.id} invoice={inv} />
          ))}
        </div>
      )}
    </section>
  );
}

function InvoiceCard({ invoice }: { invoice: Invoice }) {
  const title =
    invoice.vendor_name ??
    invoice.invoice_number ??
    invoice.original_filename;
  const subtitle = invoice.invoice_number && invoice.vendor_name
    ? `#${invoice.invoice_number}`
    : invoice.original_filename;

  return (
    <Link
      href={`/invoices/${invoice.id}`}
      className="group flex flex-col gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:border-foreground/20"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted/60 text-muted-foreground">
          <FileText className="size-4" aria-hidden="true" />
        </div>
        <StatusBadge
          variant={statusToVariant(invoice.status)}
          className="text-[10px] py-0.5 px-1.5"
        >
          {formatStatusLabel(invoice.status)}
        </StatusBadge>
      </div>
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium text-foreground group-hover:text-foreground">
          {title}
        </span>
        {subtitle !== title && (
          <span className="truncate text-xs text-muted-foreground">
            {subtitle}
          </span>
        )}
      </div>
      <div className="flex items-end justify-between">
        <span className="text-[15px] font-semibold tabular-nums text-foreground">
          {invoice.total_amount != null
            ? formatCurrency(invoice.total_amount)
            : "—"}
        </span>
        <span className="text-[11px] text-muted-foreground tabular-nums">
          {formatDate(invoice.processed_at ?? invoice.uploaded_at)}
        </span>
      </div>
    </Link>
  );
}

function EmptyState() {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card/40 px-6 py-12 text-center">
      <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-muted">
        <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
      </div>
      <p className="text-sm font-medium text-foreground">No invoices yet</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Processed invoices will appear here
      </p>
    </div>
  );
}
