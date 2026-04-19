"use client";

import { useMemo, useState } from "react";
import { X, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { StatusBadge } from "@/components/ui/status-badge";
import type { PreviewInvoiceMeta } from "../use-preview-and-download";
import type { UniverAPI } from "@/components/spreadsheet/univer/types";

interface InvoiceSidebarProps {
  invoices: PreviewInvoiceMeta[];
  univerAPI: UniverAPI | null;
  onClose: () => void;
}

function statusToVariant(status: string | null): "success" | "warning" | "error" | null {
  switch (status) {
    case "approved":
    case "exported":
      return "success";
    case "failed":
    case "cancelled":
      return "error";
    case "ready_for_review":
      return "warning";
    default:
      return null;
  }
}

export function InvoiceSidebar({
  invoices,
  univerAPI,
  onClose,
}: InvoiceSidebarProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const filtered = useMemo(() => {
    let items = invoices;
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      items = items.filter(
        (inv) =>
          inv.vendor_name?.toLowerCase().includes(q) ||
          inv.invoice_number?.toLowerCase().includes(q),
      );
    }
    if (statusFilter !== "all") {
      items = items.filter((inv) => inv.status === statusFilter);
    }
    return items;
  }, [invoices, search, statusFilter]);

  const statuses = useMemo(() => {
    const set = new Set<string>();
    for (const inv of invoices) {
      if (inv.status) set.add(inv.status);
    }
    return Array.from(set).sort();
  }, [invoices]);

  const handleClick = (invoiceId: string) => {
    if (!univerAPI) return;
    // Find the row index: invoices are in order, row 0 is header, so row index = invoice index + 1
    const idx = invoices.findIndex((inv) => inv.id === invoiceId);
    if (idx < 0) return;
    try {
      const wb = univerAPI.getActiveWorkbook();
      const sheet = wb?.getActiveSheet();
      if (!sheet) return;
      sheet.getRange(idx + 1, 0).activate();
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex h-full w-[280px] shrink-0 flex-col border-r border-border bg-background">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-sm font-semibold text-foreground">
          Invoices ({invoices.length})
        </span>
        <Button variant="ghost" size="icon-xs" onClick={onClose}>
          <X className="size-3.5" />
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-2 border-b border-border px-3 py-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor or invoice #..."
            className="h-7 pl-8 text-xs"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-7 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="all">All statuses</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {s.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      </div>

      {/* Invoice list */}
      <ScrollArea className="flex-1">
        <div className="flex flex-col">
          {filtered.map((inv, idx) => (
            <button
              key={inv.id}
              onClick={() => handleClick(inv.id)}
              className="flex items-center gap-3 border-b border-border/50 px-3 py-2.5 text-left hover:bg-muted/50 transition-colors"
            >
              <span className="text-[11px] font-medium text-muted-foreground tabular-nums w-5 shrink-0">
                {idx + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-foreground">
                  {inv.vendor_name ?? "Unknown vendor"}
                </p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {inv.invoice_number ?? inv.id.slice(0, 8)}
                </p>
              </div>
              {inv.status && (
                <StatusBadge variant={statusToVariant(inv.status)} className="text-[10px] px-1.5 py-0">
                  {inv.status.replace(/_/g, " ")}
                </StatusBadge>
              )}
            </button>
          ))}
          {filtered.length === 0 && (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">
              No invoices match your filters.
            </p>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
