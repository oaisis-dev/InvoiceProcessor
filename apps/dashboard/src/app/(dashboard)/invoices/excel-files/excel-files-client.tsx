"use client";

import { useState, useMemo, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FileSpreadsheet,
  Download,
  Eye,
  Search,
  Calendar,
  ChevronRight,
  ClipboardList,
  ChevronUp,
  Trash2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/format";

interface ExcelExport {
  id: string;
  filename: string;
  invoice_count: number;
  total_amount: number | null;
  file_size: number | null;
  created_at: string;
  invoice_ids: string[];
}

interface InvoiceDetail {
  id: string;
  vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  total_amount: number | null;
  status: string;
  original_filename: string;
}

interface ExcelFilesClientProps {
  exports: ExcelExport[];
  invoiceMap?: Record<string, InvoiceDetail>;
}

function formatFileSize(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const STATUS_COLORS: Record<string, string> = {
  approved: "bg-emerald-500/10 text-emerald-700",
  exported: "bg-emerald-500/10 text-emerald-700",
  ready_for_review: "bg-amber-500/10 text-amber-700",
  processing: "bg-blue-500/10 text-blue-700",
  failed: "bg-red-500/10 text-red-700",
};

function StatusBadge({ status }: { status: string }) {
  const label = status.replace(/_/g, " ");
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium capitalize ${STATUS_COLORS[status] ?? "bg-muted text-muted-foreground"}`}
    >
      {label}
    </span>
  );
}

function ExcelFileCard({
  file,
  onOpen,
  onDownload,
  onDelete,
  prefetchedInvoices,
}: {
  file: ExcelExport;
  onOpen: () => void;
  onDownload: () => void;
  onDelete: () => void;
  prefetchedInvoices?: InvoiceDetail[];
}) {
  const [expanded, setExpanded] = useState(false);

  const invoices = useMemo(() => {
    if (prefetchedInvoices) return prefetchedInvoices;
    return null;
  }, [prefetchedInvoices]);

  const toggleExpand = useCallback(() => {
    setExpanded((prev) => !prev);
  }, []);

  return (
    <div className="group rounded-xl border border-border bg-background transition-shadow hover:shadow-md">
      <div className="flex items-center gap-4 px-5 py-4">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/10">
          <FileSpreadsheet className="size-5 text-primary" strokeWidth={2.75} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">
            {file.filename}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {formatDate(file.created_at)} &middot; {file.invoice_count}{" "}
            {file.invoice_count === 1 ? "invoice" : "invoices"}
            {file.file_size ? ` \u00b7 ${formatFileSize(file.file_size)}` : ""}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold tabular-nums text-foreground">
            {formatCurrency(file.total_amount)}
          </p>
        </div>
      </div>

      {/* Action buttons */}
      <div className="flex items-center gap-2 border-t border-border/50 px-5 py-3">
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 text-xs"
          onClick={onOpen}
        >
          <Eye className="size-3.5" />
          Open
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 text-xs"
          onClick={onDownload}
        >
          <Download className="size-3.5" />
          Download
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 text-xs"
          onClick={toggleExpand}
        >
          {expanded ? (
            <ChevronUp className="size-3.5" />
          ) : (
            <ClipboardList className="size-3.5" />
          )}
          {file.invoice_count} {file.invoice_count === 1 ? "Invoice" : "Invoices"}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto gap-1.5 text-xs text-destructive hover:text-destructive"
          onClick={onDelete}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>

      {/* Expandable invoice list */}
      {expanded && (
        <div className="border-t border-border/50">
          {!invoices || invoices.length === 0 ? (
            <div className="px-5 py-4 text-xs text-muted-foreground">
              No invoice details available.
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border/50 text-left text-muted-foreground">
                    <th className="px-5 py-2 font-medium">Vendor</th>
                    <th className="px-3 py-2 font-medium">Invoice #</th>
                    <th className="px-3 py-2 font-medium">Date</th>
                    <th className="px-3 py-2 text-right font-medium">Amount</th>
                    <th className="px-5 py-2 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/30">
                  {invoices.map((inv) => (
                    <tr
                      key={inv.id}
                      className="transition-colors hover:bg-muted/30"
                    >
                      <td className="px-5 py-2.5">
                        <Link
                          href={`/invoices/review?id=${inv.id}`}
                          className="font-medium text-foreground hover:underline"
                        >
                          {inv.vendor_name ?? inv.original_filename}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground">
                        {inv.invoice_number ?? "\u2014"}
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground">
                        {inv.invoice_date
                          ? formatDate(inv.invoice_date)
                          : "\u2014"}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                        {formatCurrency(inv.total_amount)}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <StatusBadge status={inv.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ExcelFilesClient({
  exports: initialExports,
  invoiceMap = {},
}: ExcelFilesClientProps) {
  const router = useRouter();
  const [exports, setExports] = useState(initialExports);
  const [search, setSearch] = useState("");
  const [filterDate, setFilterDate] = useState("");

  const filtered = useMemo(() => {
    let result = exports;
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((f) => f.filename.toLowerCase().includes(q));
    }
    if (filterDate) {
      result = result.filter(
        (f) =>
          new Date(f.created_at).toISOString().slice(0, 10) === filterDate,
      );
    }
    return result;
  }, [exports, search, filterDate]);

  const handleOpen = useCallback(
    (file: ExcelExport) => {
      const qs = new URLSearchParams();
      qs.set("ids", file.invoice_ids.join(","));
      router.push(`/invoices/export?${qs.toString()}`);
    },
    [router],
  );

  const handleDownload = useCallback(async (file: ExcelExport) => {
    try {
      const isDark = document.documentElement.classList.contains("dark");
      const res = await fetch("/api/invoices/export-selected", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: file.invoice_ids,
          format: "xlsx",
          theme: isDark ? "dark" : "light",
        }),
      });
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }, []);

  const handleDelete = useCallback(async (file: ExcelExport) => {
    try {
      const res = await fetch(`/api/excel-exports/${file.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setExports((prev) => prev.filter((f) => f.id !== file.id));
      }
    } catch {
      // ignore
    }
  }, []);

  return (
    <div className="flex flex-col gap-6">
      {/* Filters */}
      <div className="flex items-center gap-3">
        <div className="relative max-w-sm flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search files..."
            className="h-9 pl-10"
          />
        </div>
        <div className="relative">
          <Calendar className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="date"
            value={filterDate}
            onChange={(e) => setFilterDate(e.target.value)}
            className="h-9 w-44 pl-10"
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
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-16">
          <FileSpreadsheet className="mb-4 size-12 text-muted-foreground/30" />
          <p className="text-sm font-medium text-foreground">
            No exported Excel files yet
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Export invoices to see your saved spreadsheets here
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
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {filtered.map((file) => (
            <ExcelFileCard
              key={file.id}
              file={file}
              onOpen={() => handleOpen(file)}
              onDownload={() => void handleDownload(file)}
              onDelete={() => void handleDelete(file)}
              prefetchedInvoices={
                file.invoice_ids
                  .map((id) => invoiceMap[id] as InvoiceDetail | undefined)
                  .filter((inv): inv is InvoiceDetail => inv != null)
              }
            />
          ))}
        </div>
      )}

      {/* Summary */}
      {filtered.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {filtered.length} file{filtered.length === 1 ? "" : "s"} &middot;{" "}
          {filtered.reduce((s, f) => s + f.invoice_count, 0)} total invoices
        </p>
      )}
    </div>
  );
}
