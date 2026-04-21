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
  Building2,
  Copy,
  X,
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

// ---------------------------------------------------------------------------
// Derived data helpers
// ---------------------------------------------------------------------------

function buildVendorList(
  exports: ExcelExport[],
  invoiceMap: Record<string, InvoiceDetail>,
): string[] {
  const vendors = new Set<string>();
  for (const file of exports) {
    for (const id of file.invoice_ids) {
      const inv = invoiceMap[id];
      if (inv?.vendor_name) vendors.add(inv.vendor_name);
    }
  }
  return [...vendors].sort((a, b) => a.localeCompare(b));
}

function buildOverlapMap(exports: ExcelExport[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const file of exports) {
    for (const id of file.invoice_ids) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  // Only keep IDs that appear in 2+ exports
  for (const [id, count] of counts) {
    if (count < 2) counts.delete(id);
  }
  return counts;
}

// ---------------------------------------------------------------------------
// ExcelFileCard
// ---------------------------------------------------------------------------

function ExcelFileCard({
  file,
  onOpen,
  onDownload,
  onDelete,
  prefetchedInvoices,
  overlapCount,
}: {
  file: ExcelExport;
  onOpen: () => void;
  onDownload: () => void;
  onDelete: () => void;
  prefetchedInvoices?: InvoiceDetail[];
  overlapCount: number;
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
          <FileSpreadsheet
            className="size-5 text-primary"
            strokeWidth={2.75}
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-foreground">
              {file.filename}
            </p>
            {overlapCount > 0 && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                <Copy className="size-2.5" />
                {overlapCount} shared
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {formatDate(file.created_at)} &middot; {file.invoice_count}{" "}
            {file.invoice_count === 1 ? "invoice" : "invoices"}
            {file.file_size
              ? ` \u00b7 ${formatFileSize(file.file_size)}`
              : ""}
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
          {file.invoice_count}{" "}
          {file.invoice_count === 1 ? "Invoice" : "Invoices"}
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
                    <th className="px-3 py-2 text-right font-medium">
                      Amount
                    </th>
                    <th className="px-5 py-2 text-right font-medium">
                      Status
                    </th>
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
                          href={`/invoices/${inv.id}`}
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

// ---------------------------------------------------------------------------
// Filter pill button
// ---------------------------------------------------------------------------

function FilterPill({
  label,
  active,
  onClick,
  onClear,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  onClear?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={active && onClear ? onClear : onClick}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
        active
          ? "border-primary/30 bg-primary/10 text-foreground"
          : "border-border bg-background text-muted-foreground hover:text-foreground"
      }`}
    >
      {label}
      {active && onClear && <X className="size-3" />}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function ExcelFilesClient({
  exports: initialExports,
  invoiceMap = {},
}: ExcelFilesClientProps) {
  const router = useRouter();
  const [exports, setExports] = useState(initialExports);
  const [search, setSearch] = useState("");
  const [filterDate, setFilterDate] = useState("");
  const [filterVendor, setFilterVendor] = useState("");
  const [filterOverlap, setFilterOverlap] = useState(false);
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [showVendorPicker, setShowVendorPicker] = useState(false);

  // Derived data — computed once from all exports
  const vendors = useMemo(
    () => buildVendorList(exports, invoiceMap),
    [exports, invoiceMap],
  );
  const overlapMap = useMemo(() => buildOverlapMap(exports), [exports]);

  // Per-file overlap counts
  const fileOverlapCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const file of exports) {
      counts[file.id] = file.invoice_ids.filter((id) =>
        overlapMap.has(id),
      ).length;
    }
    return counts;
  }, [exports, overlapMap]);

  const hasAnyFilter =
    !!search || !!filterDate || !!filterVendor || filterOverlap || !!invoiceSearch;

  const filtered = useMemo(() => {
    let result = exports;

    // Filename search
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((f) => f.filename.toLowerCase().includes(q));
    }

    // Date filter
    if (filterDate) {
      result = result.filter(
        (f) =>
          new Date(f.created_at).toISOString().slice(0, 10) === filterDate,
      );
    }

    // Vendor filter — show only exports containing invoices from this vendor
    if (filterVendor) {
      const v = filterVendor;
      result = result.filter((f) =>
        f.invoice_ids.some((id) => invoiceMap[id]?.vendor_name === v),
      );
    }

    // Overlap filter — only exports that share invoices with other exports
    if (filterOverlap) {
      result = result.filter((f) =>
        f.invoice_ids.some((id) => overlapMap.has(id)),
      );
    }

    // Invoice search — search by vendor name or invoice number within exports
    if (invoiceSearch.trim()) {
      const q = invoiceSearch.toLowerCase();
      result = result.filter((f) =>
        f.invoice_ids.some((id) => {
          const inv = invoiceMap[id];
          if (!inv) return false;
          return (
            inv.vendor_name?.toLowerCase().includes(q) ||
            inv.invoice_number?.toLowerCase().includes(q) ||
            inv.original_filename?.toLowerCase().includes(q)
          );
        }),
      );
    }

    return result;
  }, [
    exports,
    search,
    filterDate,
    filterVendor,
    filterOverlap,
    invoiceSearch,
    invoiceMap,
    overlapMap,
  ]);

  const clearAll = useCallback(() => {
    setSearch("");
    setFilterDate("");
    setFilterVendor("");
    setFilterOverlap(false);
    setInvoiceSearch("");
    setShowVendorPicker(false);
  }, []);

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

  // Filtered vendor list for the picker dropdown
  const [vendorQuery, setVendorQuery] = useState("");
  const filteredVendors = useMemo(() => {
    if (!vendorQuery.trim()) return vendors;
    const q = vendorQuery.toLowerCase();
    return vendors.filter((v) => v.toLowerCase().includes(q));
  }, [vendors, vendorQuery]);

  return (
    <div className="flex flex-col gap-6">
      {/* Filters — row 1: search + date */}
      <div className="flex flex-col gap-3">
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
          <div className="relative max-w-sm flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={invoiceSearch}
              onChange={(e) => setInvoiceSearch(e.target.value)}
              placeholder="Search by vendor or invoice #..."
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
        </div>

        {/* Filters — row 2: pills */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Vendor filter */}
          <div className="relative">
            <FilterPill
              label={
                filterVendor
                  ? `Vendor: ${filterVendor}`
                  : "Filter by vendor"
              }
              active={!!filterVendor}
              onClick={() => setShowVendorPicker((prev) => !prev)}
              onClear={() => {
                setFilterVendor("");
                setShowVendorPicker(false);
              }}
            />
            {showVendorPicker && !filterVendor && (
              <div className="absolute left-0 top-full z-20 mt-1 w-64 rounded-lg border border-border bg-popover p-2 shadow-lg">
                <Input
                  value={vendorQuery}
                  onChange={(e) => setVendorQuery(e.target.value)}
                  placeholder="Search vendors..."
                  className="mb-2 h-8 text-xs"
                  autoFocus
                />
                <div className="max-h-48 overflow-y-auto">
                  {filteredVendors.length === 0 ? (
                    <p className="px-2 py-3 text-xs text-muted-foreground">
                      No vendors found
                    </p>
                  ) : (
                    filteredVendors.map((v) => (
                      <button
                        key={v}
                        type="button"
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted"
                        onClick={() => {
                          setFilterVendor(v);
                          setShowVendorPicker(false);
                          setVendorQuery("");
                        }}
                      >
                        <Building2 className="size-3 shrink-0 text-muted-foreground" />
                        {v}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Overlap filter */}
          {overlapMap.size > 0 && (
            <FilterPill
              label={`Overlapping invoices (${overlapMap.size})`}
              active={filterOverlap}
              onClick={() => setFilterOverlap(true)}
              onClear={() => setFilterOverlap(false)}
            />
          )}

          {hasAnyFilter && (
            <Button
              variant="ghost"
              size="sm"
              onClick={clearAll}
              className="text-xs text-muted-foreground"
            >
              Clear all
            </Button>
          )}
        </div>
      </div>

      {/* File cards */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-16">
          <FileSpreadsheet className="mb-4 size-12 text-muted-foreground/30" />
          <p className="text-sm font-medium text-foreground">
            {hasAnyFilter
              ? "No files match your filters"
              : "No exported Excel files yet"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {hasAnyFilter
              ? "Try adjusting your search or filters"
              : "Export invoices to see your saved spreadsheets here"}
          </p>
          {hasAnyFilter ? (
            <Button
              variant="outline"
              size="sm"
              className="mt-4 gap-1.5"
              onClick={clearAll}
            >
              Clear filters
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="mt-4 gap-1.5"
              onClick={() => router.push("/invoices")}
            >
              Go to Invoices
              <ChevronRight className="size-3.5" />
            </Button>
          )}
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
              overlapCount={fileOverlapCounts[file.id] ?? 0}
              prefetchedInvoices={file.invoice_ids
                .map((id) => invoiceMap[id] as InvoiceDetail | undefined)
                .filter((inv): inv is InvoiceDetail => inv != null)}
            />
          ))}
        </div>
      )}

      {/* Summary */}
      {filtered.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {filtered.length} file{filtered.length === 1 ? "" : "s"} &middot;{" "}
          {filtered.reduce((s, f) => s + f.invoice_count, 0)} total invoices
          {overlapMap.size > 0 && (
            <span>
              {" "}
              &middot; {overlapMap.size} invoice
              {overlapMap.size === 1 ? "" : "s"} in multiple exports
            </span>
          )}
        </p>
      )}
    </div>
  );
}
