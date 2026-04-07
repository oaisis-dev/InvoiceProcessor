import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { Invoice } from "@/types/database";
import { formatCurrency } from "@/lib/format";
import { formatStatusLabel, statusToVariant } from "@/lib/invoice/invoice-status";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface RecentlyProcessedTableProps {
  invoices: Invoice[];
  maxRows?: number;
}

function formatUploadedAt(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function RecentlyProcessedTable({
  invoices,
  maxRows = 10,
}: RecentlyProcessedTableProps) {
  // Sort newest-first by upload time
  const rows = [...invoices]
    .sort(
      (a, b) =>
        new Date(b.uploaded_at).getTime() - new Date(a.uploaded_at).getTime(),
    )
    .slice(0, maxRows);

  return (
    <section
      aria-labelledby="recently-uploaded-heading"
      className="flex flex-col gap-3"
    >
      {/* Header row */}
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2
            id="recently-uploaded-heading"
            className="text-base font-semibold text-foreground"
          >
            Recently uploaded
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Newest invoices from email intake and manual uploads
          </p>
        </div>
        <Link
          href="/invoices"
          className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-foreground/30 transition-colors"
        >
          View all
          <ArrowUpRight className="size-3" aria-hidden="true" />
        </Link>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-border hover:bg-transparent">
              <TableHead className="h-9 px-4 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Vendor
              </TableHead>
              <TableHead className="h-9 px-4 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Invoice #
              </TableHead>
              <TableHead className="h-9 px-4 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Status
              </TableHead>
              <TableHead className="h-9 px-4 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Amount
              </TableHead>
              <TableHead className="h-9 px-4 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Source
              </TableHead>
              <TableHead className="h-9 px-4 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Uploaded
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={6}
                  className="h-24 text-center text-xs text-muted-foreground"
                >
                  No invoices uploaded yet.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((inv) => <InvoiceRow key={inv.id} invoice={inv} />)
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function InvoiceRow({ invoice }: { invoice: Invoice }) {
  return (
    <TableRow className="group h-11 border-b border-border/60 transition-colors hover:bg-muted/30 last:border-0">
      <TableCell className="px-4 py-2">
        <Link
          href={`/invoices/${invoice.id}`}
          className="truncate text-sm font-medium text-foreground group-hover:underline underline-offset-4"
        >
          {invoice.vendor_name ?? invoice.original_filename}
        </Link>
      </TableCell>
      <TableCell className="px-4 py-2 text-xs text-muted-foreground tabular-nums">
        {invoice.invoice_number ?? "—"}
      </TableCell>
      <TableCell className="px-4 py-2">
        <StatusBadge
          variant={statusToVariant(invoice.status)}
          className="text-[10px] py-0.5 px-2"
        >
          {formatStatusLabel(invoice.status)}
        </StatusBadge>
      </TableCell>
      <TableCell className="px-4 py-2 text-right text-sm font-medium tabular-nums text-foreground">
        {invoice.total_amount != null
          ? formatCurrency(invoice.total_amount)
          : "—"}
      </TableCell>
      <TableCell className="px-4 py-2">
        <span className="inline-flex items-center rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          {invoice.source === "email" ? "Email" : "Web"}
        </span>
      </TableCell>
      <TableCell className="px-4 py-2 text-right text-xs text-muted-foreground tabular-nums">
        {formatUploadedAt(invoice.uploaded_at)}
      </TableCell>
    </TableRow>
  );
}
