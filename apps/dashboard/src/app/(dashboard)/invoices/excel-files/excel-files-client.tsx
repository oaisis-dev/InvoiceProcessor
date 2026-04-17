"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  FileSpreadsheet,
  Download,
  Eye,
  Search,
  Calendar,
  ChevronRight,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/format";

interface ExportedInvoice {
  id: string;
  vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  total_amount: number | null;
  status: string;
  exported_at: string | null;
  original_filename: string;
}

interface ExcelFilesClientProps {
  invoices: ExportedInvoice[];
}

/** Group invoices by export date (YYYY-MM-DD). */
function groupByExportDate(
  invoices: ExportedInvoice[],
): Map<string, ExportedInvoice[]> {
  const groups = new Map<string, ExportedInvoice[]>();
  for (const inv of invoices) {
    const date = inv.exported_at
      ? new Date(inv.exported_at).toISOString().slice(0, 10)
      : "Unknown";
    const group = groups.get(date) ?? [];
    group.push(inv);
    groups.set(date, group);
  }
  return groups;
}

function ExcelFileCard({
  date,
  invoices,
  onOpen,
  onDownload,
}: {
  date: string;
  invoices: ExportedInvoice[];
  onOpen: (ids: string[]) => void;
  onDownload: (ids: string[]) => void;
}) {
  const totalAmount = invoices.reduce(
    (sum, inv) => sum + (inv.total_amount ?? 0),
    0,
  );
  const vendors = new Set(invoices.map((inv) => inv.vendor_name ?? "Unknown"));
  const ids = invoices.map((inv) => inv.id);

  return (
    <div className="group rounded-xl border border-border bg-background hover:shadow-md transition-shadow">
      {/* Header */}
      <div className="flex items-center gap-4 border-b border-border/50 px-5 py-4">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10">
          <FileSpreadsheet className="size-5 text-emerald-600" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">
            invoices-{date}.xlsx
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Exported {formatDate(date)} &middot; {invoices.length}{" "}
            {invoices.length === 1 ? "invoice" : "invoices"} &middot;{" "}
            {vendors.size} {vendors.size === 1 ? "vendor" : "vendors"}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold text-foreground tabular-nums">
            {formatCurrency(totalAmount)}
          </p>
        </div>
      </div>

      {/* Invoice list preview (first 5) */}
      <div className="px-5 py-3">
        <div className="flex flex-col gap-1.5">
          {invoices.slice(0, 5).map((inv) => (
            <div
              key={inv.id}
              className="flex items-center gap-3 text-xs text-muted-foreground"
            >
              <span className="truncate flex-1 font-medium text-foreground/80">
                {inv.vendor_name ?? inv.original_filename}
              </span>
              <span className="tabular-nums">
                {inv.invoice_number ?? "—"}
              </span>
              <span className="tabular-nums w-20 text-right">
                {formatCurrency(inv.total_amount)}
              </span>
            </div>
          ))}
          {invoices.length > 5 && (
            <p className="text-xs text-muted-foreground/60">
              +{invoices.length - 5} more invoices
            </p>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 border-t border-border/50 px-5 py-3">
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 text-xs"
          onClick={() => onOpen(ids)}
        >
          <Eye className="size-3.5" />
          Open in Excel
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 text-xs"
          onClick={() => onDownload(ids)}
        >
          <Download className="size-3.5" />
          Download
        </Button>
        <span className="ml-auto text-[11px] text-muted-foreground">
          {invoices.length} invoices
        </span>
      </div>
    </div>
  );
}

export function ExcelFilesClient({ invoices }: ExcelFilesClientProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [filterDate, setFilterDate] = useState("");

  const grouped = useMemo(() => {
    let filtered = invoices;
    if (search.trim()) {
      const q = search.toLowerCase();
      filtered = filtered.filter(
        (inv) =>
          inv.vendor_name?.toLowerCase().includes(q) ||
          inv.invoice_number?.toLowerCase().includes(q),
      );
    }
    if (filterDate) {
      filtered = filtered.filter(
        (inv) =>
          inv.exported_at &&
          new Date(inv.exported_at).toISOString().slice(0, 10) === filterDate,
      );
    }
    return groupByExportDate(filtered);
  }, [invoices, search, filterDate]);

  const handleOpen = (ids: string[]) => {
    const qs = new URLSearchParams();
    qs.set("ids", ids.join(","));
    router.push(`/invoices/export?${qs.toString()}`);
  };

  const handleDownload = async (ids: string[]) => {
    try {
      const res = await fetch("/api/invoices/export-selected", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, format: "xlsx" }),
      });
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `invoices-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Filters */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor or invoice #..."
            className="pl-10 h-9"
          />
        </div>
        <div className="relative">
          <Calendar className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="date"
            value={filterDate}
            onChange={(e) => setFilterDate(e.target.value)}
            className="pl-10 h-9 w-44"
          />
        </div>
        {(search || filterDate) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch("");
              setFilterDate("");
            }}
            className="text-xs text-muted-foreground"
          >
            Clear filters
          </Button>
        )}
      </div>

      {/* File cards */}
      {grouped.size === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-16">
          <FileSpreadsheet className="size-12 text-muted-foreground/30 mb-4" />
          <p className="text-sm font-medium text-foreground">
            No exported Excel files yet
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Approve invoices and export them to see your files here
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-4 gap-1.5"
            onClick={() => router.push("/invoices")}
          >
            Go to Invoices
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {Array.from(grouped.entries()).map(([date, invs]) => (
            <ExcelFileCard
              key={date}
              date={date}
              invoices={invs}
              onOpen={handleOpen}
              onDownload={handleDownload}
            />
          ))}
        </div>
      )}

      {/* Summary */}
      {grouped.size > 0 && (
        <p className="text-xs text-muted-foreground">
          {grouped.size} export{grouped.size === 1 ? "" : "s"} &middot;{" "}
          {invoices.length} total invoices
        </p>
      )}
    </div>
  );
}
