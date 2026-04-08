"use client";

import { useState, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  SlidersHorizontal,
  List,
  LayoutGrid,
  Download,
  ChevronDown,
  MoreVertical,
  Plus,
  Bookmark,
  FileText,
} from "lucide-react";
import type { Invoice } from "@/types/database";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { InvoicePreviewSheet } from "@/components/invoice/invoice-preview-sheet";
import { InvoiceStatusBadge } from "./invoice-status-badge";
import { InlineAlertRow } from "./inline-alert-row";
import { InvoicesPagination } from "./invoices-pagination";

// ---------------------------------------------------------------------------
// Tab definitions
// ---------------------------------------------------------------------------

type InvoiceTab = "overview" | "drafts" | "for_approval" | "for_payment" | "history";

const TABS: { value: InvoiceTab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "drafts", label: "Drafts" },
  { value: "for_approval", label: "For approval" },
  { value: "for_payment", label: "For payment" },
  { value: "history", label: "History" },
];

function getTabStatuses(tab: InvoiceTab): string[] | null {
  switch (tab) {
    case "overview":
      return null; // all
    case "drafts":
      return ["uploaded", "queued", "processing", "ready_for_review"];
    case "for_approval":
      return ["ready_for_review"];
    case "for_payment":
      return ["approved"];
    case "history":
      return ["exported", "cancelled"];
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Filter chip definitions
// ---------------------------------------------------------------------------

type FilterChip = "missing_info" | "ready_for_review" | "queued";

const FILTER_CHIPS: { value: FilterChip; label: string }[] = [
  { value: "missing_info", label: "Missing info" },
  { value: "ready_for_review", label: "Ready for review" },
  { value: "queued", label: "Queued" },
];

function matchesChipFilter(invoice: Invoice, chip: FilterChip): boolean {
  switch (chip) {
    case "missing_info":
      return invoice.has_total_mismatch || invoice.is_non_invoice || !invoice.vendor_name || !invoice.invoice_number;
    case "ready_for_review":
      return invoice.status === "ready_for_review";
    case "queued":
      return invoice.status === "queued" || invoice.status === "uploaded";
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
    <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-stone-100 text-xs font-semibold text-stone-600">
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
}

export function InvoicesPageClient({
  invoices,
  totalCount,
  currentPage,
  totalPages,
  perPage,
  orgConfigVersion,
}: InvoicesPageClientProps) {
  const router = useRouter();
  // Local UI state
  const [activeTab, setActiveTab] = useState<InvoiceTab>("overview");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeChips, setActiveChips] = useState<Set<FilterChip>>(new Set());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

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

    return result;
  }, [invoices, activeTab, searchQuery, activeChips]);

  // Build inline alerts (duplicate warnings, fraud risk)
  const alertsMap = useMemo(() => {
    const map = new Map<string, { type: "duplicate" | "fraud"; message: string; linkText?: string; linkHref?: string }>();
    for (const inv of filteredInvoices) {
      if (inv.duplicate_status === "suspected") {
        map.set(inv.id, {
          type: "duplicate",
          message: `This draft may be a duplicate of `,
          linkText: `INV# ${inv.invoice_number ?? inv.original_filename}`,
          linkHref: inv.duplicate_of ? `/invoices/${inv.duplicate_of}` : undefined,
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

  return (
    <div className="flex flex-col gap-0 -mt-2 -mx-4 sm:-mx-6 lg:-mx-8">
      {/* Page header */}
      <div className="mb-1 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between">
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Invoices
          </h1>
          {/* New invoice button + tour popover */}
          <div className="relative">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="gap-2 bg-stone-900 text-white hover:bg-stone-800 rounded-xl px-5">
                  <Plus className="size-4" />
                  New invoice
                  <ChevronDown className="size-3.5 ml-1 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onClick={() => router.push("/upload")}>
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

      {/* Tabs row */}
      <div className="flex items-center justify-between border-b border-stone-200 mt-2 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-0">
          {TABS.map((tab) => (
            <button
              key={tab.value}
              onClick={() => setActiveTab(tab.value)}
              className={`relative px-4 py-3 text-sm font-medium transition-colors ${
                activeTab === tab.value
                  ? "text-stone-900"
                  : "text-stone-400 hover:text-stone-600"
              }`}
            >
              {tab.label}
              {activeTab === tab.value && (
                <div className="absolute bottom-0 left-4 right-4 h-[2px] bg-stone-900 rounded-full" />
              )}
            </button>
          ))}
        </div>
        <button className="flex items-center gap-1.5 text-sm text-stone-400 hover:text-stone-600 transition-colors pb-3">
          <Bookmark className="size-3.5" />
          Save as new view
        </button>
      </div>

      {/* Controls row */}
      <div className="flex items-center justify-between py-3 gap-3 px-4 sm:px-6 lg:px-8">
        {/* Left: search + filter chips */}
        <div className="flex items-center gap-2.5">
          {/* Search input */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-stone-400" />
            <input
              type="text"
              placeholder="Search or filter..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 w-52 rounded-full border border-stone-200 bg-white pl-9 pr-3 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-900/10 focus:border-stone-300 transition-all"
            />
          </div>

          {/* Filter button */}
          <button className="flex size-9 items-center justify-center rounded-full border border-stone-200 bg-white text-stone-400 hover:text-stone-600 hover:border-stone-300 transition-colors">
            <SlidersHorizontal className="size-4" />
          </button>

          {/* Status label */}
          <span className="text-xs text-stone-400 font-medium ml-1">Status</span>

          {/* Filter chips */}
          {FILTER_CHIPS.map((chip) => (
            <button
              key={chip.value}
              onClick={() => toggleChip(chip.value)}
              className={`h-7 rounded-full px-3 text-xs font-medium transition-all ${
                activeChips.has(chip.value)
                  ? "bg-stone-900 text-white"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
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
            className={`flex size-8 items-center justify-center rounded-lg border transition-colors ${
              viewMode === "list"
                ? "border-stone-300 bg-stone-100 text-stone-700"
                : "border-stone-200 bg-white text-stone-400 hover:text-stone-600"
            }`}
          >
            <List className="size-4" />
          </button>
          <button
            onClick={() => setViewMode("grid")}
            className={`flex size-8 items-center justify-center rounded-lg border transition-colors ${
              viewMode === "grid"
                ? "border-stone-300 bg-stone-100 text-stone-700"
                : "border-stone-200 bg-white text-stone-400 hover:text-stone-600"
            }`}
          >
            <LayoutGrid className="size-4" />
          </button>
          <button className="flex size-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-400 hover:text-stone-600 transition-colors">
            <Download className="size-4" />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 rounded-lg h-8 text-stone-600 border-stone-200"
              >
                Options
                <ChevronDown className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem>Export all to Excel</DropdownMenuItem>
              <DropdownMenuItem>Export by category</DropdownMenuItem>
              <DropdownMenuItem>Bulk approve</DropdownMenuItem>
              <DropdownMenuItem>Bulk retry</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* List view */}
      {viewMode === "list" ? (
        <div className="border-t border-stone-200 bg-white overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-stone-200 hover:bg-transparent">
                <TableHead className="w-12 pl-4 border-r border-stone-100">
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={toggleAll}
                    aria-label="Select all invoices"
                  />
                </TableHead>
                <TableHead className="text-xs font-medium text-stone-400 uppercase tracking-wider border-r border-stone-100">
                  Vendor / submitter
                </TableHead>
                <TableHead className="text-xs font-medium text-stone-400 uppercase tracking-wider border-r border-stone-100">
                  Status
                </TableHead>
                <TableHead className="text-xs font-medium text-stone-400 uppercase tracking-wider text-right border-r border-stone-100">
                  Amount
                </TableHead>
                <TableHead className="text-xs font-medium text-stone-400 uppercase tracking-wider border-r border-stone-100">
                  Invoice #
                </TableHead>
                <TableHead className="text-xs font-medium text-stone-400 uppercase tracking-wider border-r border-stone-100">
                  Due date
                </TableHead>
                <TableHead className="text-xs font-medium text-stone-400 uppercase tracking-wider border-r border-stone-100">
                  Invoice date
                </TableHead>
                <TableHead className="text-xs font-medium text-stone-400 uppercase tracking-wider border-r border-stone-100">
                  Actions
                </TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredInvoices.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="h-32 text-center text-sm text-stone-400">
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
                      onReview={() => router.push(`/invoices/${invoice.id}`)}
                      onPreview={() => {
                        setPreviewId(invoice.id);
                        setSheetOpen(true);
                      }}
                      alert={alert}
                    />
                  );
                })
              )}
            </TableBody>
          </Table>

          {/* Footer */}
          <div className="flex items-center justify-between border-t border-stone-100 px-4 py-3">
            <div className="flex items-center gap-2">
              {someSelected && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="text-stone-500 gap-1">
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
              <span className="text-sm text-stone-500">
                <span className="font-medium text-stone-700">
                  {(currentPage - 1) * perPage + 1}&ndash;{Math.min(currentPage * perPage, totalCount)}
                </span>
                {" "}of {totalCount} invoices
                {" "}&middot;{" "}
                <span className="font-medium text-stone-700">{formatCurrency(totalValue)}</span> total
              </span>
              <InvoicesPagination currentPage={currentPage} totalPages={totalPages} />
            </div>
          </div>
        </div>
      ) : (
        /* Grid view */
        <div className="px-4 sm:px-6 lg:px-8">
          {filteredInvoices.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-sm text-stone-400">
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
                    onReview={() => router.push(`/invoices/${invoice.id}`)}
                    onPreview={() => {
                      setPreviewId(invoice.id);
                      setSheetOpen(true);
                    }}
                  />
                );
              })}
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between border-t border-stone-100 px-4 py-3 mt-4">
            <div className="flex items-center gap-2">
              {someSelected && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="text-stone-500 gap-1">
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
              <span className="text-sm text-stone-500">
                <span className="font-medium text-stone-700">
                  {(currentPage - 1) * perPage + 1}&ndash;{Math.min(currentPage * perPage, totalCount)}
                </span>
                {" "}of {totalCount} invoices
                {" "}&middot;{" "}
                <span className="font-medium text-stone-700">{formatCurrency(totalValue)}</span> total
              </span>
              <InvoicesPagination currentPage={currentPage} totalPages={totalPages} />
            </div>
          </div>
        </div>
      )}

      {/* Preview sheet */}
      <InvoicePreviewSheet
        invoiceId={previewId}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
      />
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
  onPreview,
  alert,
}: {
  invoice: Invoice;
  currency: string | undefined;
  isSelected: boolean;
  onToggle: () => void;
  onReview: () => void;
  onPreview: () => void;
  alert?: { type: "duplicate" | "fraud"; message: string; linkText?: string; linkHref?: string };
}) {
  return (
    <>
      <TableRow className="border-b border-stone-100 hover:bg-stone-50/50 group h-[68px]">
        {/* Checkbox */}
        <TableCell className="pl-4 border-r border-stone-100">
          <Checkbox
            checked={isSelected}
            onCheckedChange={onToggle}
            aria-label={`Select invoice ${invoice.invoice_number ?? invoice.original_filename}`}
          />
        </TableCell>

        {/* Vendor / submitter */}
        <TableCell className="border-r border-stone-100">
          <div className="flex items-center gap-3">
            <VendorAvatar name={invoice.vendor_name} />
            <div className="min-w-0">
              <p className="text-sm font-medium text-stone-900 truncate">
                {invoice.vendor_name ?? invoice.original_filename}
              </p>
              <p className="text-xs text-stone-400 truncate">
                <SourceLabel source={invoice.source} />
                {" "}&middot;{" "}
                {formatDate(invoice.uploaded_at)}
              </p>
            </div>
          </div>
        </TableCell>

        {/* Status */}
        <TableCell className="border-r border-stone-100">
          <InvoiceStatusBadge status={invoice.status} invoice={invoice} />
        </TableCell>

        {/* Amount */}
        <TableCell className="text-right border-r border-stone-100">
          <span className="text-sm font-medium text-stone-900">
            {formatCurrency(invoice.total_amount, currency)}
            {currency && currency !== "USD" ? (
              <span className="text-stone-400 ml-1">{currency}</span>
            ) : (
              <span className="text-stone-400 ml-1">USD</span>
            )}
          </span>
        </TableCell>

        {/* Invoice # */}
        <TableCell className="border-r border-stone-100">
          <span className="text-sm text-stone-600">
            {invoice.invoice_number ?? "\u2014"}
          </span>
        </TableCell>

        {/* Due date */}
        <TableCell className="border-r border-stone-100">
          <span className="text-sm text-stone-600">
            {formatDate(invoice.invoice_date)}
          </span>
        </TableCell>

        {/* Invoice date */}
        <TableCell className="border-r border-stone-100">
          <span className="text-sm text-stone-600">
            {formatDate(invoice.invoice_date)}
          </span>
        </TableCell>

        {/* Actions */}
        <TableCell className="border-r border-stone-100">
          <Button
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onReview();
            }}
            className="rounded-lg h-8 px-4 text-xs font-medium border-stone-200 text-stone-700 hover:bg-stone-50"
          >
            Review
          </Button>
        </TableCell>

        {/* More actions */}
        <TableCell>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex size-7 items-center justify-center rounded-md text-stone-400 hover:text-stone-600 hover:bg-stone-100 transition-colors opacity-0 group-hover:opacity-100">
                <MoreVertical className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onReview}>
                Open invoice
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onPreview}>
                Quick preview
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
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
  onPreview,
}: {
  invoice: Invoice;
  currency: string | undefined;
  isSelected: boolean;
  onToggle: () => void;
  onReview: () => void;
  onPreview: () => void;
}) {
  return (
    <div
      className={`group relative flex flex-col rounded-xl border bg-white shadow-sm hover:shadow-md transition-shadow cursor-pointer overflow-hidden ${
        isSelected ? "border-stone-400 ring-1 ring-stone-400" : "border-stone-200"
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
          <FileText className="size-4 text-stone-400" />
          <span className="text-sm font-medium text-stone-900 truncate max-w-[140px]">
            {invoice.vendor_name ?? invoice.original_filename}
          </span>
        </div>
        <div onClick={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex size-6 items-center justify-center rounded-md text-stone-400 hover:text-stone-600 hover:bg-stone-100 transition-colors">
                <MoreVertical className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onReview}>Open invoice</DropdownMenuItem>
              <DropdownMenuItem onClick={onPreview}>Quick preview</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Preview area - mimics a document thumbnail */}
      <div className="mx-3 mt-1 mb-2 rounded-lg bg-stone-50 border border-stone-100 p-4 flex flex-col items-center justify-center min-h-[120px]">
        <div className="flex flex-col items-center gap-2 text-center">
          <VendorAvatar name={invoice.vendor_name} />
          <p className="text-lg font-semibold text-stone-900">
            {formatCurrency(invoice.total_amount, currency)}
            {currency && currency !== "USD" && (
              <span className="text-xs text-stone-400 ml-1">{currency}</span>
            )}
          </p>
          <InvoiceStatusBadge status={invoice.status} invoice={invoice} />
        </div>
      </div>

      {/* Footer info */}
      <div className="px-3 pb-3 flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <span className="text-xs text-stone-500 truncate">
            INV# {invoice.invoice_number ?? "\u2014"}
          </span>
          <span className="text-xs text-stone-400">
            {formatDate(invoice.invoice_date)}
          </span>
        </div>
        <p className="text-xs text-stone-400 truncate">
          <SourceLabel source={invoice.source} /> &middot; {formatDate(invoice.uploaded_at)}
        </p>
      </div>
    </div>
  );
}
