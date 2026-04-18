"use client";

import { useMemo, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  FileSpreadsheet,
  Download,
  Eye,
  Search,
  Calendar,
  ChevronRight,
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

interface ExcelFilesClientProps {
  exports: ExcelExport[];
}

function formatFileSize(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ExcelFileCard({
  file,
  onOpen,
  onDownload,
  onDelete,
}: {
  file: ExcelExport;
  onOpen: () => void;
  onDownload: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="group rounded-xl border border-border bg-background hover:shadow-md transition-shadow">
      <div className="flex items-center gap-4 px-5 py-4">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10">
          <FileSpreadsheet className="size-5 text-emerald-600" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">
            {file.filename}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {formatDate(file.created_at)} &middot; {file.invoice_count}{" "}
            {file.invoice_count === 1 ? "invoice" : "invoices"}
            {file.file_size ? ` \u00b7 ${formatFileSize(file.file_size)}` : ""}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold text-foreground tabular-nums">
            {formatCurrency(file.total_amount)}
          </p>
        </div>
      </div>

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
        {!file.id.startsWith("legacy-") && (
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-xs text-destructive hover:text-destructive ml-auto"
            onClick={onDelete}
          >
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}

export function ExcelFilesClient({ exports: initialExports }: ExcelFilesClientProps) {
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
        (f) => new Date(f.created_at).toISOString().slice(0, 10) === filterDate,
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
      const isLegacy = file.id.startsWith("legacy-");
      const res = isLegacy
        ? await fetch("/api/invoices/export-selected", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: file.invoice_ids, format: "xlsx" }),
          })
        : await fetch(`/api/excel-exports/${file.id}`);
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
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search files..."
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
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-16">
          <FileSpreadsheet className="size-12 text-muted-foreground/30 mb-4" />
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
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((file) => (
            <ExcelFileCard
              key={file.id}
              file={file}
              onOpen={() => handleOpen(file)}
              onDownload={() => void handleDownload(file)}
              onDelete={() => void handleDelete(file)}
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
