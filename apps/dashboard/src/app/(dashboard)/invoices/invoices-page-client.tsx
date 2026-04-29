"use client";

import { useState, useMemo, useCallback, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  Search,
  SlidersHorizontal,
  List,
  LayoutGrid,
  Download,
  ChevronDown,
  MoreVertical,
  Plus,
  FileText,
  Trash2,
} from "lucide-react";
import type { Invoice } from "@/types/database";
import { useInvoiceListRealtime } from "@/hooks/use-invoice-list-realtime";
import { formatCurrency, formatDate, getInvoiceCurrency } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useUploadModal } from "@/components/upload/upload-modal-context";
import { deleteInvoice } from "@/lib/api/api-client";
import { toast } from "@/lib/toast";
import { InvoiceStatusBadge } from "./invoice-status-badge";
import { InlineAlertRow } from "./inline-alert-row";
import { InvoicesPagination } from "./invoices-pagination";
import { ActivityLogView } from "./activity-log-view";

// ---------------------------------------------------------------------------
// Tab definitions
// ---------------------------------------------------------------------------

type InvoiceTab = "overview" | "drafts" | "history";

const TABS: { value: InvoiceTab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "drafts", label: "Drafts" },
  { value: "history", label: "History" },
];

function getTabStatuses(tab: InvoiceTab): string[] | null {
  switch (tab) {
    case "overview":
      return null; // all
    case "drafts":
      return ["uploaded", "queued", "processing", "ready_for_review"];
    case "history":
      return ["approved", "exported", "failed", "cancelled"];
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Filter chip definitions
// ---------------------------------------------------------------------------

type FilterChip = "missing_info" | "processed";

const FILTER_CHIPS: { value: FilterChip; label: string }[] = [
  { value: "missing_info", label: "Missing info" },
  { value: "processed", label: "Processed" },
];

type SourceFilter = "web_upload" | "email";

const SOURCE_CHIPS: { value: SourceFilter; label: string }[] = [
  { value: "web_upload", label: "Uploaded" },
  { value: "email", label: "Email" },
];

function getQualityScore(invoice: Invoice): number | null {
  const meta = (invoice.metadata ?? {}) as Record<string, unknown>;
  // Check metadata.ocr_quality_score (0-100 scale)
  if (typeof meta.ocr_quality_score === "number") return meta.ocr_quality_score;
  // Check confidence_scores.ocr (0-1 scale, convert to 0-100)
  const conf = invoice.confidence_scores as Record<string, unknown> | null;
  if (conf && typeof conf.ocr === "number") return conf.ocr * 100;
  return null;
}

function matchesChipFilter(invoice: Invoice, chip: FilterChip): boolean {
  const meta = (invoice.metadata ?? {}) as Record<string, unknown>;
  switch (chip) {
    case "missing_info":
      return invoice.has_total_mismatch || invoice.is_non_invoice || !invoice.vendor_name || !invoice.invoice_number;
    case "processed": {
      // Explicit review_reason from new pipeline
      if (meta.review_reason === "processed") return true;
      // Quality score = 100
      const score = getQualityScore(invoice);
      if (score !== null && score >= 100) return true;
      // Fallback: no issues detected = clean extraction
      return invoice.status === "ready_for_review"
        && !invoice.has_total_mismatch
        && !invoice.is_non_invoice
        && !invoice.error_message
        && !!invoice.vendor_name
        && !!invoice.invoice_number
        && invoice.total_amount != null;
    }
    default:
      return true;
  }
}

// ---------------------------------------------------------------------------
// Vendor avatar
// ---------------------------------------------------------------------------

function VendorAvatar({ name }: { name: string | null }) {
  const initials = name
    ? name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0])
        .join("")
        .toUpperCase()
    : "?";

  return (
    <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground/70">
      {initials}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Source label
// ---------------------------------------------------------------------------

function SourceLabel({ source }: { source: "web_upload" | "email" }) {
  return source === "email" ? "Email Inbox" : "Manual Upload";
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

interface InvoicesPageClientProps {
  invoices: Invoice[];
  totalCount: number;
  currentPage: number;
  totalPages: number;
  perPage: number;
  orgConfigVersion: number;
  /** All invoices (unfiltered) for the History tab's invoice filter dropdown. */
  allInvoices?: Invoice[];
}

export function InvoicesPageClient({
  invoices,
  totalCount,
  currentPage,
  totalPages,
  perPage,
  orgConfigVersion,
  allInvoices,
}: InvoicesPageClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { open: openUploadModal } = useUploadModal();

  // Repaint the server-rendered list whenever the pipeline writes to an
  // invoice in this org — newly uploaded rows appear, "Missing info" rows
  // transition to "Ready for review" with vendor/amount/etc populated, all
  // without the user reloading the tab.
  const refreshList = useCallback(() => router.refresh(), [router]);
  useInvoiceListRealtime(refreshList);

  // Tab is local state. Clicking a tab updates the URL via history.replaceState
  // — NOT router.replace — to avoid a full server component re-render on every
  // tab switch.
  //
  // Initial value is "overview" rather than URL-derived so that the server's
  // prerender (which has no access to search params) matches the client's
  // first render. The effect below picks up the real URL value post-hydration.
  // Without this, useSearchParams() returns empty during SSR but the real URL
  // on the client, the rendered tree shape diverges, React's useId counter
  // desynchronizes, and Radix dropdown IDs mismatch (hydration error).
  const [activeTab, setActiveTabState] = useState<InvoiceTab>("overview");

  // Keep tab in sync with the URL: runs once after mount to pick up the
  // initial ?tab= param, and again whenever the URL changes externally
  // (sidebar deep-link, back/forward).
  useEffect(() => {
    const raw = searchParams.get("tab");
    const next: InvoiceTab =
      raw === "drafts" || raw === "history" || raw === "overview"
        ? raw
        : "overview";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing URL → local state intentionally
    setActiveTabState((current) => (current === next ? current : next));
  }, [searchParams]);

  const setActiveTab = useCallback((next: InvoiceTab) => {
    setActiveTabState(next);
    // Shallow URL update — no SSR re-render, no data refetch.
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (next === "overview") {
        params.delete("tab");
      } else {
        params.set("tab", next);
      }
      const qs = params.toString();
      const url = qs ? `/invoices?${qs}` : "/invoices";
      window.history.replaceState(null, "", url);
    }
  }, []);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeChips, setActiveChips] = useState<Set<FilterChip>>(new Set());
  const [activeSources, setActiveSources] = useState<Set<SourceFilter>>(new Set());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  // Navigate to the preview-first export page with the selected ids in the
  // query string. The preview page fetches /api/invoices/export-selected in
  // preview mode and renders a table before the user downloads the file.
  const handleExportSelected = useCallback(() => {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    const qs = new URLSearchParams();
    qs.set("ids", ids.join(","));
    router.push(`/invoices/export?${qs.toString()}`);
  }, [selectedIds, router]);

  const handleBulkDelete = useCallback(async () => {
    if (selectedIds.size === 0) return;
    setIsBulkDeleting(true);
    const ids = Array.from(selectedIds);
    const results = await Promise.allSettled(
      ids.map((id) => deleteInvoice(id)),
    );
    const successes = results.filter((r) => r.status === "fulfilled").length;
    const failures = results.length - successes;
    setIsBulkDeleting(false);
    setShowBulkDeleteConfirm(false);
    if (successes > 0) {
      toast.success(
        `Deleted ${successes} invoice${successes === 1 ? "" : "s"}`,
      );
      setSelectedIds(new Set());
      router.refresh();
    }
    if (failures > 0) {
      toast.error(
        `Failed to delete ${failures} invoice${failures === 1 ? "" : "s"}`,
      );
    }
  }, [selectedIds, router]);

  // Filter invoices client-side by tab + search + chips
  const filteredInvoices = useMemo(() => {
    let result = invoices;

    // Tab filter
    const tabStatuses = getTabStatuses(activeTab);
    if (tabStatuses) {
      result = result.filter((inv) => tabStatuses.includes(inv.status));
    }

    // Search filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (inv) =>
          (inv.vendor_name?.toLowerCase().includes(q)) ||
          (inv.invoice_number?.toLowerCase().includes(q)) ||
          (inv.original_filename?.toLowerCase().includes(q)) ||
          (inv.total_amount != null && formatCurrency(inv.total_amount).toLowerCase().includes(q))
      );
    }

    // Chip filters (union — show invoices matching ANY active chip)
    if (activeChips.size > 0) {
      result = result.filter((inv) => {
        for (const chip of activeChips) {
          if (matchesChipFilter(inv, chip)) return true;
        }
        return false;
      });
    }

    // Source filter
    if (activeSources.size > 0) {
      result = result.filter((inv) => activeSources.has(inv.source as SourceFilter));
    }

    return result;
  }, [invoices, activeTab, searchQuery, activeChips, activeSources]);

  // Build inline alerts (duplicate warnings, fraud risk)
  const alertsMap = useMemo(() => {
    const map = new Map<string, { type: "duplicate" | "fraud"; message: string; linkText?: string; linkHref?: string }>();
    for (const inv of filteredInvoices) {
      if (inv.duplicate_status === "suspected") {
        map.set(inv.id, {
          type: "duplicate",
          message: `This draft may be a duplicate of `,
          linkText: `INV# ${inv.invoice_number ?? inv.original_filename}`,
          linkHref: inv.duplicate_of ? `/invoices/review?id=${inv.duplicate_of}` : undefined,
        });
      }
    }
    return map;
  }, [filteredInvoices]);

  // Total value of filtered invoices
  const totalValue = useMemo(
    () => filteredInvoices.reduce((sum, inv) => sum + (inv.total_amount ?? 0), 0),
    [filteredInvoices]
  );

  // Selection handlers
  const allSelected = filteredInvoices.length > 0 && filteredInvoices.every((inv) => selectedIds.has(inv.id));
  const someSelected = filteredInvoices.some((inv) => selectedIds.has(inv.id));

  const toggleAll = useCallback(() => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredInvoices.map((inv) => inv.id)));
    }
  }, [allSelected, filteredInvoices]);

  const toggleOne = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const toggleChip = useCallback((chip: FilterChip) => {
    setActiveChips((prev) => {
      const next = new Set(prev);
      if (next.has(chip)) {
        next.delete(chip);
      } else {
        next.add(chip);
      }
      return next;
    });
  }, []);

  const toggleSource = useCallback((source: SourceFilter) => {
    setActiveSources((prev) => {
      const next = new Set(prev);
      if (next.has(source)) {
        next.delete(source);
      } else {
        next.add(source);
      }
      return next;
    });
  }, []);

  return (
    <div className="flex flex-col gap-0 -mt-2 -mx-4 sm:-mx-6 lg:-mx-8">
      {/* Page header */}
      <div className="mb-1 px-4 sm:px-6 lg:px-8">
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          Invoices
        </h1>
      </div>

      {/* Tabs row — tabs on the left, actions on the right, same baseline */}
      <div className="flex items-center justify-between mt-2 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-0">
          {TABS.map((tab, idx) => (
            <button
              key={tab.value}
              onClick={() => setActiveTab(tab.value)}
              className={`relative py-3 text-sm font-medium transition-colors cursor-pointer ${
                idx === 0 ? "pr-4" : "px-4"
              } ${
                activeTab === tab.value
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground/70"
              }`}
            >
              {tab.label}
              {activeTab === tab.value && (
                <motion.div
                  layoutId="invoices-active-tab-underline"
                  className={`absolute bottom-0 right-4 h-[2px] bg-foreground rounded-full ${idx === 0 ? "left-0" : "left-4"}`}
                  transition={{ type: "spring", stiffness: 500, damping: 38 }}
                />
              )}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 pb-2">
          <div className="relative">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90 rounded-xl px-5">
                  <Plus className="size-4" />
                  New invoice
                  <ChevronDown className="size-3.5 ml-1 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onClick={openUploadModal}>
                  Upload PDF
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => router.push("/settings/email-accounts")}>
                  Forward from email
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {/* Controls row — hidden on the History tab, which has its own filters */}
      {activeTab !== "history" && (
      <div className="flex items-center justify-between py-3 gap-3 px-4 sm:px-6 lg:px-8">
        {/* Left: search + filter chips */}
        <div className="flex items-center gap-2.5">
          {/* Search input */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search or filter..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 w-52 rounded-full border border-border bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-border transition-all"
            />
          </div>

          {/* Filter button with dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className={`flex size-9 items-center justify-center rounded-full border transition-colors cursor-pointer ${
                activeSources.size > 0
                  ? "border-border bg-muted text-foreground"
                  : "border-border bg-background text-muted-foreground hover:text-foreground/70 hover:border-border"
              }`}>
                <SlidersHorizontal className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-48 p-2">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider px-2 py-1.5">Source</p>
              {SOURCE_CHIPS.map((chip) => (
                <DropdownMenuItem
                  key={chip.value}
                  onClick={(e) => {
                    e.preventDefault();
                    toggleSource(chip.value);
                  }}
                  className="flex items-center justify-between cursor-pointer"
                >
                  <span className="text-sm">{chip.label}</span>
                  {activeSources.has(chip.value) && (
                    <span className="size-2 rounded-full bg-foreground" />
                  )}
                </DropdownMenuItem>
              ))}
              {activeSources.size > 0 && (
                <>
                  <div className="h-px bg-muted my-1" />
                  <DropdownMenuItem
                    onClick={() => setActiveSources(new Set())}
                    className="text-sm text-muted-foreground cursor-pointer"
                  >
                    Clear filters
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Active source filter pills */}
          {activeSources.size > 0 && (
            <>
              {Array.from(activeSources).map((source) => (
                <button
                  key={source}
                  onClick={() => toggleSource(source)}
                  className="h-7 rounded-full px-3 text-xs font-medium bg-primary text-primary-foreground flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  {SOURCE_CHIPS.find((c) => c.value === source)?.label}
                  <span className="text-primary-foreground/60">&times;</span>
                </button>
              ))}
            </>
          )}

          {/* Status label */}
          <span className="text-xs text-muted-foreground font-medium ml-1">Status</span>

          {/* Filter chips */}
          {FILTER_CHIPS.map((chip) => (
            <button
              key={chip.value}
              onClick={() => toggleChip(chip.value)}
              className={`h-7 rounded-full px-3 text-xs font-medium transition-all cursor-pointer ${
                activeChips.has(chip.value)
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-foreground/70 hover:bg-muted/80"
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {/* Right: view + options */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setViewMode("list")}
            className={`flex size-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              viewMode === "list"
                ? "border-border bg-muted text-foreground"
                : "border-border bg-background text-muted-foreground hover:text-foreground/70"
            }`}
          >
            <List className="size-4" />
          </button>
          <button
            onClick={() => setViewMode("grid")}
            className={`flex size-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              viewMode === "grid"
                ? "border-border bg-muted text-foreground"
                : "border-border bg-background text-muted-foreground hover:text-foreground/70"
            }`}
          >
            <LayoutGrid className="size-4" />
          </button>
          <button
            onClick={handleExportSelected}
            disabled={selectedIds.size === 0}
            title={
              selectedIds.size === 0
                ? "Select one or more invoices to export"
                : `Preview export for ${selectedIds.size} invoice${selectedIds.size === 1 ? "" : "s"}`
            }
            className="flex size-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground hover:text-foreground/70 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Download className="size-4" />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 rounded-lg h-8 text-foreground/70 border-border"
              >
                Options
                <ChevronDown className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={selectedIds.size === 0}
                onClick={handleExportSelected}
              >
                Export selected to Excel
                {selectedIds.size > 0 ? ` (${selectedIds.size})` : ""}
              </DropdownMenuItem>
              <DropdownMenuItem>Bulk approve</DropdownMenuItem>
              <DropdownMenuItem>Bulk retry</DropdownMenuItem>
              <DropdownMenuItem
                disabled={selectedIds.size === 0}
                onSelect={() => setShowBulkDeleteConfirm(true)}
                className="text-destructive focus:text-destructive"
              >
                <Trash2 className="size-4" />
                Delete selected
                {selectedIds.size > 0 ? ` (${selectedIds.size})` : ""}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      )}

      <AlertDialog
        open={showBulkDeleteConfirm}
        onOpenChange={setShowBulkDeleteConfirm}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Permanently delete {selectedIds.size} invoice
              {selectedIds.size === 1 ? "" : "s"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove the selected invoices, all
              extracted data, and the uploaded PDFs. This action cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBulkDeleting}>
              Keep invoices
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleBulkDelete();
              }}
              disabled={isBulkDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isBulkDeleting
                ? "Deleting…"
                : `Delete ${selectedIds.size} invoice${selectedIds.size === 1 ? "" : "s"}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* List view — wrapped in AnimatePresence so tab switches fade/slide smoothly */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.09, ease: "easeOut" }}
        >
      {activeTab === "history" ? (
        <ActivityLogView invoices={allInvoices ?? invoices} />
      ) : viewMode === "list" ? (
        <div className="mx-4 sm:mx-6 lg:mx-8 rounded-xl border border-border bg-background overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-border hover:bg-transparent">
                <TableHead className="w-12 pl-4 border-r border-border/50">
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={toggleAll}
                    aria-label="Select all invoices"
                  />
                </TableHead>
                <TableHead className="text-xs font-medium text-muted-foreground uppercase tracking-wider border-r border-border">
                  Vendor / submitter
                </TableHead>
                <TableHead className="text-xs font-medium text-muted-foreground uppercase tracking-wider border-r border-border/50">
                  Status
                </TableHead>
                <TableHead className="text-xs font-medium text-muted-foreground uppercase tracking-wider text-right border-r border-border/50">
                  Amount
                </TableHead>
                <TableHead className="text-xs font-medium text-muted-foreground uppercase tracking-wider border-r border-border/50">
                  Invoice #
                </TableHead>
                <TableHead className="text-xs font-medium text-muted-foreground uppercase tracking-wider border-r border-border/50">
                  Due date
                </TableHead>
                <TableHead className="text-xs font-medium text-muted-foreground uppercase tracking-wider border-r border-border">
                  Invoice date
                </TableHead>
                <TableHead className="text-xs font-medium text-muted-foreground uppercase tracking-wider text-center">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredInvoices.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="h-32 text-center text-sm text-muted-foreground">
                    No invoices found. Try adjusting your filters or upload new invoices.
                  </TableCell>
                </TableRow>
              ) : (
                filteredInvoices.map((invoice) => {
                  const alert = alertsMap.get(invoice.id);
                  const currency = getInvoiceCurrency(invoice);
                  return (
                    <InvoiceRowWithAlert
                      key={invoice.id}
                      invoice={invoice}
                      currency={currency}
                      isSelected={selectedIds.has(invoice.id)}
                      onToggle={() => toggleOne(invoice.id)}
                      onReview={() => router.push(`/invoices/review?id=${invoice.id}`)}
                      alert={alert}
                    />
                  );
                })
              )}
            </TableBody>
          </Table>

          {/* Footer */}
          <div className="flex items-center justify-between border-t border-border/50 px-4 py-3">
            <div className="flex items-center gap-2">
              {someSelected && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="text-muted-foreground gap-1">
                      Select
                      <ChevronDown className="size-3" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onClick={toggleAll}>
                      {allSelected ? "Deselect all" : "Select all"}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            <div className="flex items-center gap-4">
              <span className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">
                  {(currentPage - 1) * perPage + 1}&ndash;{Math.min(currentPage * perPage, totalCount)}
                </span>
                {" "}of {totalCount} invoices
                {" "}&middot;{" "}
                <span className="font-medium text-foreground">{formatCurrency(totalValue)}</span> total
              </span>
              <InvoicesPagination currentPage={currentPage} totalPages={totalPages} />
            </div>
          </div>
        </div>
      ) : (
        /* Grid view */
        <div className="px-4 sm:px-6 lg:px-8">
          {filteredInvoices.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-sm text-muted-foreground">
              No invoices found. Try adjusting your filters or upload new invoices.
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {filteredInvoices.map((invoice) => {
                const currency = getInvoiceCurrency(invoice);
                return (
                  <InvoiceCard
                    key={invoice.id}
                    invoice={invoice}
                    currency={currency}
                    isSelected={selectedIds.has(invoice.id)}
                    onToggle={() => toggleOne(invoice.id)}
                    onReview={() => router.push(`/invoices/review?id=${invoice.id}`)}
                  />
                );
              })}
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between border-t border-border/50 px-4 py-3 mt-4">
            <div className="flex items-center gap-2">
              {someSelected && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="text-muted-foreground gap-1">
                      Select
                      <ChevronDown className="size-3" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onClick={toggleAll}>
                      {allSelected ? "Deselect all" : "Select all"}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            <div className="flex items-center gap-4">
              <span className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">
                  {(currentPage - 1) * perPage + 1}&ndash;{Math.min(currentPage * perPage, totalCount)}
                </span>
                {" "}of {totalCount} invoices
                {" "}&middot;{" "}
                <span className="font-medium text-foreground">{formatCurrency(totalValue)}</span> total
              </span>
              <InvoicesPagination currentPage={currentPage} totalPages={totalPages} />
            </div>
          </div>
        </div>
      )}
        </motion.div>
      </AnimatePresence>

    </div>
  );
}

// ---------------------------------------------------------------------------
// Invoice row + inline alert
// ---------------------------------------------------------------------------

function InvoiceRowWithAlert({
  invoice,
  currency,
  isSelected,
  onToggle,
  onReview,
  alert,
}: {
  invoice: Invoice;
  currency: string | undefined;
  isSelected: boolean;
  onToggle: () => void;
  onReview: () => void;
  alert?: { type: "duplicate" | "fraud"; message: string; linkText?: string; linkHref?: string };
}) {
  return (
    <>
      <TableRow className="border-b border-border/50 hover:bg-muted/50 group h-[68px]">
        {/* Checkbox */}
        <TableCell className="pl-4 border-r border-border/50">
          <Checkbox
            checked={isSelected}
            onCheckedChange={onToggle}
            aria-label={`Select invoice ${invoice.invoice_number ?? invoice.original_filename}`}
          />
        </TableCell>

        {/* Vendor / submitter */}
        <TableCell className="border-r border-border">
          <div className="flex items-center gap-3">
            <VendorAvatar name={invoice.vendor_name} />
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground truncate">
                {invoice.vendor_name ?? invoice.original_filename}
              </p>
              <p className="text-xs text-muted-foreground truncate">
                <SourceLabel source={invoice.source} />
                {" "}&middot;{" "}
                {formatDate(invoice.uploaded_at)}
              </p>
            </div>
          </div>
        </TableCell>

        {/* Status */}
        <TableCell className="border-r border-border/50">
          <InvoiceStatusBadge status={invoice.status} invoice={invoice} />
        </TableCell>

        {/* Amount */}
        <TableCell className="text-right border-r border-border/50">
          <span className="text-sm font-medium text-foreground">
            {formatCurrency(invoice.total_amount, currency)}
            {currency && currency !== "USD" ? (
              <span className="text-muted-foreground ml-1">{currency}</span>
            ) : (
              <span className="text-muted-foreground ml-1">USD</span>
            )}
          </span>
        </TableCell>

        {/* Invoice # */}
        <TableCell className="border-r border-border/50">
          <span className="text-sm text-foreground/70">
            {invoice.invoice_number ?? "\u2014"}
          </span>
        </TableCell>

        {/* Due date */}
        <TableCell className="border-r border-border/50">
          <span className="text-sm text-foreground/70">
            {formatDate(invoice.invoice_date)}
          </span>
        </TableCell>

        {/* Invoice date */}
        <TableCell className="border-r border-border">
          <span className="text-sm text-foreground/70">
            {formatDate(invoice.invoice_date)}
          </span>
        </TableCell>

        {/* Actions */}
        <TableCell className="text-center">
          <Button
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onReview();
            }}
            className="rounded-lg h-8 px-4 text-xs font-semibold bg-[#c8d630] hover:bg-[#b8c420] text-[#2a2d00] border-0 shadow-none"
          >
            Review
          </Button>
        </TableCell>

      </TableRow>

      {/* Inline alert row */}
      {alert && (
        <InlineAlertRow
          type={alert.type}
          message={alert.message}
          linkText={alert.linkText}
          linkHref={alert.linkHref}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Invoice card (grid view)
// ---------------------------------------------------------------------------

function InvoiceCard({
  invoice,
  currency,
  isSelected,
  onToggle,
  onReview,
}: {
  invoice: Invoice;
  currency: string | undefined;
  isSelected: boolean;
  onToggle: () => void;
  onReview: () => void;
}) {
  return (
    <div
      className={`group relative flex flex-col rounded-xl border bg-background shadow-sm hover:shadow-md transition-shadow cursor-pointer overflow-hidden ${
        isSelected ? "border-border ring-1 ring-ring" : "border-border"
      }`}
      onClick={onReview}
    >
      {/* Checkbox + kebab header */}
      <div className="flex items-center justify-between px-3 pt-3 pb-1">
        <div className="flex items-center gap-2">
          <div onClick={(e) => e.stopPropagation()}>
            <Checkbox
              checked={isSelected}
              onCheckedChange={onToggle}
              aria-label={`Select invoice ${invoice.invoice_number ?? invoice.original_filename}`}
            />
          </div>
          <FileText className="size-4 text-muted-foreground" />
          <span className="text-sm font-medium text-foreground truncate max-w-[140px]">
            {invoice.vendor_name ?? invoice.original_filename}
          </span>
        </div>
        <div onClick={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground/70 hover:bg-muted transition-colors cursor-pointer">
                <MoreVertical className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onReview}>Open invoice</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Preview area - mimics a document thumbnail */}
      <div className="mx-3 mt-1 mb-2 rounded-lg bg-muted/50 border border-border/50 p-4 flex flex-col items-center justify-center min-h-[120px]">
        <div className="flex flex-col items-center gap-2 text-center">
          <VendorAvatar name={invoice.vendor_name} />
          <p className="text-lg font-semibold text-foreground">
            {formatCurrency(invoice.total_amount, currency)}
            {currency && currency !== "USD" && (
              <span className="text-xs text-muted-foreground ml-1">{currency}</span>
            )}
          </p>
          <InvoiceStatusBadge status={invoice.status} invoice={invoice} />
        </div>
      </div>

      {/* Footer info */}
      <div className="px-3 pb-3 flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground truncate">
            INV# {invoice.invoice_number ?? "\u2014"}
          </span>
          <span className="text-xs text-muted-foreground">
            {formatDate(invoice.invoice_date)}
          </span>
        </div>
        <p className="text-xs text-muted-foreground truncate">
          <SourceLabel source={invoice.source} /> &middot; {formatDate(invoice.uploaded_at)}
        </p>
      </div>
    </div>
  );
}
