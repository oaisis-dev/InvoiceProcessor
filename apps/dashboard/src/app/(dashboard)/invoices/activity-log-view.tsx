"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Upload,
  CheckCircle2,
  FileText,
  AlertCircle,
  RefreshCw,
  Trash2,
  Send,
  Eye,
  Clock,
  Search,
  ChevronDown,
  X,
} from "lucide-react";
import { formatCurrency, formatDate, formatDateTime, getInvoiceCurrency } from "@/lib/format";
import { Input } from "@/components/ui/input";
import type { Invoice } from "@/types/database";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ActivityEvent {
  id: string;
  event_type: string;
  category: string;
  severity: "info" | "warning" | "critical";
  resource_type: string | null;
  resource_id: string | null;
  payload: Record<string, unknown>;
  created_at: string;
  actor: { id: string; name: string | null; email: string | null } | null;
}

interface ActivityLogResponse {
  events: ActivityEvent[];
}

// ---------------------------------------------------------------------------
// Event metadata — icon, label, color per event_type
// ---------------------------------------------------------------------------

type EventMeta = {
  icon: typeof Upload;
  label: string;
  color: string;
  filterKey: FilterKey;
};

type FilterKey =
  | "uploaded"
  | "processing"
  | "reviewed"
  | "approved"
  | "exported"
  | "failed"
  | "deleted"
  | "other";

const EVENT_META: Record<string, EventMeta> = {
  "invoice.upload_batch_started": {
    icon: Upload,
    label: "Uploaded",
    color: "text-blue-500 bg-blue-500/10",
    filterKey: "uploaded",
  },
  "invoice.upload_skipped_duplicate": {
    icon: AlertCircle,
    label: "Skipped as duplicate",
    color: "text-amber-500 bg-amber-500/10",
    filterKey: "uploaded",
  },
  "invoice.ready_for_review": {
    icon: Eye,
    label: "Ready for review",
    color: "text-purple-500 bg-purple-500/10",
    filterKey: "reviewed",
  },
  "invoice.needs_attention": {
    icon: AlertCircle,
    label: "Needs attention",
    color: "text-amber-500 bg-amber-500/10",
    filterKey: "reviewed",
  },
  "invoice.corrected": {
    icon: FileText,
    label: "Corrected",
    color: "text-cyan-500 bg-cyan-500/10",
    filterKey: "reviewed",
  },
  "invoice.approved": {
    icon: CheckCircle2,
    label: "Approved",
    color: "text-emerald-500 bg-emerald-500/10",
    filterKey: "approved",
  },
  "invoice.exported": {
    icon: Send,
    label: "Exported",
    color: "text-emerald-500 bg-emerald-500/10",
    filterKey: "exported",
  },
  "invoice.processing_failed": {
    icon: AlertCircle,
    label: "Processing failed",
    color: "text-red-500 bg-red-500/10",
    filterKey: "failed",
  },
  "invoice.retry_requested": {
    icon: RefreshCw,
    label: "Retry requested",
    color: "text-blue-500 bg-blue-500/10",
    filterKey: "processing",
  },
  "invoice.deleted": {
    icon: Trash2,
    label: "Deleted",
    color: "text-red-500 bg-red-500/10",
    filterKey: "deleted",
  },
  "invoice.duplicate_check_requested": {
    icon: RefreshCw,
    label: "Duplicate check",
    color: "text-cyan-500 bg-cyan-500/10",
    filterKey: "other",
  },
  "invoice.duplicate_resolved": {
    icon: CheckCircle2,
    label: "Duplicate resolved",
    color: "text-cyan-500 bg-cyan-500/10",
    filterKey: "other",
  },
  "system.config_updated": {
    icon: Upload,
    label: "Template uploaded",
    color: "text-violet-500 bg-violet-500/10",
    filterKey: "uploaded",
  },
};

const FALLBACK_META: EventMeta = {
  icon: Clock,
  label: "Activity",
  color: "text-muted-foreground bg-muted",
  filterKey: "other",
};

function getMeta(eventType: string): EventMeta {
  return EVENT_META[eventType] ?? FALLBACK_META;
}

// ---------------------------------------------------------------------------
// Filter chips
// ---------------------------------------------------------------------------

const FILTER_CHIPS: { key: FilterKey | "all"; label: string }[] = [
  { key: "all", label: "All activity" },
  { key: "uploaded", label: "Uploaded" },
  { key: "reviewed", label: "Reviewed" },
  { key: "approved", label: "Approved" },
  { key: "exported", label: "Exported" },
  { key: "failed", label: "Failed" },
  { key: "deleted", label: "Deleted" },
];

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ActivityLogView({ invoices }: { invoices: Invoice[] }) {
  const [activeFilter, setActiveFilter] = useState<FilterKey | "all">("all");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<Set<string>>(new Set());

  const selectedInvoices = useMemo(
    () => invoices.filter((inv) => selectedInvoiceIds.has(inv.id)),
    [invoices, selectedInvoiceIds],
  );

  const toggleInvoice = (id: string) => {
    setSelectedInvoiceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const clearInvoiceSelection = () => setSelectedInvoiceIds(new Set());

  // Today in the user's local timezone, formatted as YYYY-MM-DD for <input type="date">.
  // Prevents selecting future dates in the filter pickers.
  const todayISO = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }, []);

  // Sorted for stable query key
  const selectedIdsKey = useMemo(
    () => Array.from(selectedInvoiceIds).sort().join(","),
    [selectedInvoiceIds],
  );

  const { data, isLoading } = useQuery<ActivityLogResponse>({
    queryKey: ["activity-log", { dateFrom, dateTo, selectedIdsKey }],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      if (selectedInvoiceIds.size > 0) {
        for (const id of selectedInvoiceIds) params.append("resourceId", id);
        params.set("resourceType", "invoice");
      }
      const res = await fetch(
        `/api/invoices/activity-log${params.toString() ? `?${params.toString()}` : ""}`,
      );
      if (!res.ok) throw new Error("Failed to load activity log");
      return res.json() as Promise<ActivityLogResponse>;
    },
    staleTime: 15_000,
  });

  const filteredEvents = useMemo(() => {
    const events = data?.events ?? [];
    return events.filter((e) => {
      if (activeFilter !== "all" && getMeta(e.event_type).filterKey !== activeFilter) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const haystack = [
          e.event_type,
          e.actor?.name,
          e.actor?.email,
          JSON.stringify(e.payload ?? {}),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [data, activeFilter, search]);

  // Group by calendar day
  const groupedByDay = useMemo(() => {
    const groups: { day: string; events: ActivityEvent[] }[] = [];
    for (const event of filteredEvents) {
      const day = new Date(event.created_at).toDateString();
      const last = groups[groups.length - 1];
      if (last && last.day === day) {
        last.events.push(event);
      } else {
        groups.push({ day, events: [event] });
      }
    }
    return groups;
  }, [filteredEvents]);

  return (
    <div className="bg-background">
      {/* Filter row */}
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 sm:px-6 lg:px-8">
        {/* Search */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search activity..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 w-64 pl-8 text-sm"
          />
        </div>

        {/* Filter chips */}
        <div className="flex items-center gap-1.5">
          {FILTER_CHIPS.map((chip) => (
            <button
              key={chip.key}
              onClick={() => setActiveFilter(chip.key as FilterKey | "all")}
              className={`h-7 rounded-full px-3 text-xs font-medium transition-all cursor-pointer ${
                activeFilter === chip.key
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-foreground/70 hover:bg-muted/80"
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {/* Invoice picker — multi-select */}
        <InvoiceFilterPicker
          invoices={invoices}
          selected={selectedInvoices}
          selectedIds={selectedInvoiceIds}
          onToggle={toggleInvoice}
          onClear={clearInvoiceSelection}
        />

        {/* Date range — capped at today */}
        <div className="ml-auto flex items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            max={dateTo || todayISO}
            onChange={(e) => {
              const value = e.target.value;
              // Clamp: never allow future dates
              setDateFrom(value > todayISO ? todayISO : value);
            }}
            className="h-8 rounded-md border border-[var(--sidebar-border)] bg-background px-2 text-xs text-foreground cursor-pointer"
          />
          <span className="text-xs text-muted-foreground">to</span>
          <input
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            max={todayISO}
            onChange={(e) => {
              const value = e.target.value;
              setDateTo(value > todayISO ? todayISO : value);
            }}
            className="h-8 rounded-md border border-[var(--sidebar-border)] bg-background px-2 text-xs text-foreground cursor-pointer"
          />
        </div>
      </div>

      {/* Timeline */}
      <div className="px-4 py-6 sm:px-6 lg:px-8">
        {isLoading && (
          <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
            Loading activity...
          </div>
        )}
        {!isLoading && filteredEvents.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
            <Clock className="size-10 text-muted-foreground/40" />
            <p className="text-sm font-medium text-foreground">No activity yet</p>
            <p className="text-xs text-muted-foreground">
              {search || activeFilter !== "all" || dateFrom || dateTo || selectedInvoiceIds.size > 0
                ? "Try adjusting your filters."
                : "Actions on invoices will appear here."}
            </p>
          </div>
        )}

        {!isLoading && groupedByDay.length > 0 && (
          <div className="flex flex-col gap-8">
            {groupedByDay.map((group) => (
              <div key={group.day}>
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {formatDayHeading(group.day)}
                </h3>
                <ol className="relative flex flex-col gap-0">
                  {/* Vertical timeline line */}
                  <div className="absolute bottom-4 left-[15px] top-4 w-px bg-[var(--sidebar-border)]" />
                  {group.events.map((event) => (
                    <ActivityRow key={event.id} event={event} />
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Individual activity row
// ---------------------------------------------------------------------------

/** Build a detailed, specific summary from the event payload. */
function buildDetailedSummary(event: ActivityEvent): { label: string; summary: string } {
  const p = event.payload ?? {};
  const vendor = p.vendor_name as string | undefined;
  const invoiceNum = p.invoice_number as string | undefined;
  const filename = p.original_filename as string | undefined;
  const total = p.total as number | string | undefined;
  const count = p.count as number | undefined;
  const selectedCount = p.selected_count as number | undefined;
  const quality = p.quality_score as number | undefined;
  const strategy = p.ocr_strategy as string | undefined;
  const error = p.error_summary as string | undefined;
  const attempt = p.attempt as number | undefined;
  const exportTarget = p.export_target as string | undefined;
  const exportMode = p.export_mode as string | undefined;

  const invoiceRef = vendor
    ? `${vendor}${invoiceNum ? ` #${invoiceNum}` : ""}`
    : invoiceNum
      ? `Invoice #${invoiceNum}`
      : filename ?? "";

  const totalStr = total != null && total !== "" ? ` ($${Number(total).toFixed(2)})` : "";

  switch (event.event_type) {
    case "invoice.upload_batch_started": {
      const fileNames = p.file_names as string[] | undefined;
      const nameList = fileNames?.length
        ? fileNames.slice(0, 3).join(", ") + (fileNames.length > 3 ? ` +${fileNames.length - 3} more` : "")
        : null;
      return {
        label: "Uploaded",
        summary: count === 1
          ? `${nameList ?? filename ?? "1 file"} queued for processing`
          : `${count} files queued — ${nameList ?? "processing started"}`,
      };
    }

    case "invoice.upload_skipped_duplicate":
      return {
        label: "Skipped duplicate",
        summary: `${filename ?? "File"} — already uploaded`,
      };

    case "invoice.ready_for_review": {
      const parts = [invoiceRef];
      if (quality != null) parts.push(`quality ${quality}/100`);
      if (strategy) parts.push(`via ${strategy}`);
      parts.push(totalStr);
      return {
        label: "Processed",
        summary: parts.filter(Boolean).join(" · "),
      };
    }

    case "invoice.needs_attention":
      return {
        label: "Needs attention",
        summary: `${invoiceRef} — ${error ?? "validation issues found"}`,
      };

    case "invoice.corrected":
      return {
        label: "Corrected",
        summary: `${invoiceRef} — corrections saved${totalStr}`,
      };

    case "invoice.approved":
      return {
        label: "Approved",
        summary: `${invoiceRef}${totalStr}`,
      };

    case "invoice.exported":
      return {
        label: exportTarget === "download" ? "Exported to Excel" : "Downloaded",
        summary: exportMode === "multi_selected" && selectedCount
          ? `${invoiceRef} — batch of ${selectedCount} invoices${totalStr}`
          : `${invoiceRef}${totalStr}`,
      };

    case "invoice.processing_failed":
      return {
        label: "Processing failed",
        summary: `${invoiceRef || filename || "Invoice"} — ${error ?? "unknown error"}`,
      };

    case "invoice.retry_requested":
      return {
        label: "Retry requested",
        summary: `${invoiceRef} — attempt #${attempt ?? 2}`,
      };

    case "invoice.deleted":
      return {
        label: "Deleted",
        summary: `${invoiceRef || filename || "Invoice"} removed${totalStr}`,
      };

    case "invoice.duplicate_check_requested": {
      const result = p.result as string | undefined;
      const matchCount = p.match_count as number | undefined;
      return {
        label: "Duplicate check",
        summary: result === "no_matches"
          ? `${invoiceRef} — no duplicates found`
          : `${invoiceRef} — ${matchCount ?? 0} potential match${matchCount === 1 ? "" : "es"} found`,
      };
    }

    case "invoice.duplicate_resolved": {
      const action = p.duplicate_action as string | undefined;
      return {
        label: "Duplicate resolved",
        summary: `${invoiceRef} — ${action === "confirm_duplicate" ? "confirmed as duplicate" : "dismissed"}`,
      };
    }

    case "system.config_updated": {
      const configArea = p.config_area as string | undefined;
      const origFilename = p.original_filename as string | undefined;
      const totalFields = p.total_fields as number | undefined;
      const matchedFields = p.matched_fields as number | undefined;
      if (configArea === "Excel template" && origFilename) {
        return {
          label: "Template uploaded",
          summary: `${origFilename} — ${totalFields ?? 0} columns, ${matchedFields ?? 0} auto-matched`,
        };
      }
      return {
        label: "Settings updated",
        summary: configArea ?? "",
      };
    }

    default: {
      const meta = getMeta(event.event_type);
      return {
        label: meta.label,
        summary: invoiceRef || filename || (count ? `${count} files` : ""),
      };
    }
  }
}

function ActivityRow({ event }: { event: ActivityEvent }) {
  const meta = getMeta(event.event_type);
  const Icon = meta.icon;
  const { label, summary } = buildDetailedSummary(event);

  const link =
    event.resource_type === "invoice" && event.resource_id
      ? `/invoices/review?id=${event.resource_id}`
      : null;

  const content = (
    <li className="relative flex items-start gap-3 py-2.5 pl-0">
      <div
        className={`relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full ${meta.color}`}
      >
        <Icon className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="truncate text-sm text-foreground">
            <span className="font-medium">{label}</span>
            {summary && (
              <>
                {" — "}
                <span className="text-muted-foreground">{summary}</span>
              </>
            )}
          </p>
          <time className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {new Date(event.created_at).toLocaleTimeString(undefined, {
              hour: "numeric",
              minute: "2-digit",
            })}
          </time>
        </div>
        {event.actor?.name || event.actor?.email ? (
          <p className="truncate text-xs text-muted-foreground">
            by {event.actor.name ?? event.actor.email}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">by System</p>
        )}
      </div>
    </li>
  );

  if (link) {
    return (
      <Link href={link} className="block hover:bg-muted/40 rounded-md">
        {content}
      </Link>
    );
  }
  return content;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDayHeading(day: string): string {
  const date = new Date(day);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: date.getFullYear() !== today.getFullYear() ? "numeric" : undefined,
  });
}

// Re-export to satisfy lint — formatDateTime may be used for tooltip later
void formatDateTime;

// ---------------------------------------------------------------------------
// Invoice filter picker — combobox for picking a specific invoice
// ---------------------------------------------------------------------------

function InvoiceFilterPicker({
  invoices,
  selected,
  selectedIds,
  onToggle,
  onClear,
}: {
  invoices: Invoice[];
  selected: Invoice[];
  selectedIds: Set<string>;
  onToggle: (id: string) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  // Close on outside click / escape
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onClick);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Pin currently-selected invoices to the top of the list so users can
    // quickly unselect them regardless of search state.
    const matches = (inv: Invoice) => {
      if (!q) return true;
      const haystack = [inv.vendor_name, inv.invoice_number, inv.original_filename]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    };
    const selectedFirst = invoices.filter(
      (inv) => selectedIds.has(inv.id) && matches(inv),
    );
    const rest = invoices.filter(
      (inv) => !selectedIds.has(inv.id) && matches(inv),
    );
    return [...selectedFirst, ...rest].slice(0, 100);
  }, [invoices, query, selectedIds]);

  const count = selected.length;
  const label =
    count === 0
      ? "All invoices"
      : count === 1
        ? `${selected[0]!.vendor_name ?? selected[0]!.original_filename ?? "Untitled"}${
            selected[0]!.invoice_number ? ` · ${selected[0]!.invoice_number}` : ""
          }`
        : `${count} invoices`;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`h-7 rounded-full px-3 text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 max-w-[240px] ${
          count > 0
            ? "bg-primary text-primary-foreground"
            : "bg-muted text-foreground/70 hover:bg-muted/80"
        }`}
      >
        <FileText className="size-3 shrink-0" />
        <span className="truncate">{label}</span>
        {count > 0 ? (
          <X
            className="size-3 shrink-0 opacity-70 hover:opacity-100"
            onClick={(e) => {
              e.stopPropagation();
              onClear();
            }}
          />
        ) : (
          <ChevronDown className="size-3 shrink-0 opacity-70" />
        )}
      </button>

      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-[340px] rounded-lg border border-[var(--sidebar-border)] bg-popover text-popover-foreground shadow-lg">
          <div className="border-b border-[var(--sidebar-border)] p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search invoices..."
                className="h-8 w-full rounded-md border border-[var(--sidebar-border)] bg-background pl-8 pr-2 text-xs text-foreground outline-none focus-visible:border-primary"
              />
            </div>
            {count > 0 && (
              <p className="mt-1.5 px-1 text-[11px] text-muted-foreground">
                {count} selected
              </p>
            )}
          </div>

          <div className="max-h-72 overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                No invoices found.
              </p>
            ) : (
              filtered.map((inv) => {
                const isChecked = selectedIds.has(inv.id);
                return (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => onToggle(inv.id)}
                    className={`flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left cursor-pointer ${
                      isChecked ? "bg-primary/10" : "hover:bg-muted"
                    }`}
                  >
                    {/* Checkbox */}
                    <div
                      className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border transition-colors ${
                        isChecked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-[var(--sidebar-border)]"
                      }`}
                    >
                      {isChecked && <CheckCircle2 className="size-3" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {inv.vendor_name ?? inv.original_filename ?? "Untitled"}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {inv.invoice_number ?? "—"}
                        {" · "}
                        {formatCurrency(inv.total_amount, getInvoiceCurrency(inv))}
                        {" · "}
                        {formatDate(inv.invoice_date)}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {count > 0 && (
            <div className="border-t border-[var(--sidebar-border)] p-1">
              <button
                type="button"
                onClick={() => {
                  onClear();
                  setQuery("");
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
              >
                <X className="size-3" />
                Clear selection
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
