"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatStatusLabel, INVOICE_STATUSES } from "@/lib/invoice-status";
import type { InvoiceStatus, InvoiceSource, DuplicateStatus } from "@/types/database";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

type StatusOption = { value: InvoiceStatus | "all"; label: string };
type SourceOption = { value: InvoiceSource | "all"; label: string };
type DuplicateOption = { value: DuplicateStatus | "all"; label: string };

const STATUS_OPTIONS: StatusOption[] = [
  { value: "all", label: "All Statuses" },
  ...INVOICE_STATUSES.map((status) => ({
    value: status,
    label: formatStatusLabel(status),
  })),
];

const SOURCE_OPTIONS: SourceOption[] = [
  { value: "all", label: "All Sources" },
  { value: "web_upload", label: "Web Upload" },
  { value: "email", label: "Email" },
];

const DUPLICATE_OPTIONS: DuplicateOption[] = [
  { value: "all", label: "All Duplicates" },
  { value: "suspected", label: "Suspected" },
  { value: "confirmed_duplicate", label: "Confirmed" },
  { value: "dismissed", label: "Dismissed" },
  { value: "none", label: "No Duplicates" },
];

const DEBOUNCE_MS = 400;

// ---------------------------------------------------------------------------
// Search input sub-component
// ---------------------------------------------------------------------------

/**
 * Debounced search input. Uses a `key` prop (the URL search value) to reset
 * local state when the URL changes externally, avoiding setState-in-effect.
 */
function SearchInput({
  defaultValue,
  onSearch,
  disabled,
}: {
  defaultValue: string;
  onSearch: (value: string) => void;
  disabled: boolean;
}) {
  const [value, setValue] = useState(defaultValue);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = e.target.value;
      setValue(next);

      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        onSearch(next);
      }, DEBOUNCE_MS);
    },
    [onSearch]
  );

  const handleClear = useCallback(() => {
    setValue("");
    if (debounceRef.current) clearTimeout(debounceRef.current);
    onSearch("");
  }, [onSearch]);

  // Cleanup debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  return (
    <div className="relative min-w-[200px] flex-1">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <input
        type="text"
        name="invoice_search"
        autoComplete="off"
        inputMode="search"
        spellCheck={false}
        placeholder="Search invoices…"
        value={value}
        onChange={handleChange}
        disabled={disabled}
        className="h-9 w-full rounded-md border border-input bg-transparent py-1 pl-10 pr-8 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
        aria-label="Search invoices"
      />
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="absolute right-1.5 top-1/2 -translate-y-1/2"
          onClick={handleClear}
          aria-label="Clear search"
        >
          <X className="size-3.5" />
        </Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function InvoiceFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  // Derive current filter values from URL
  const currentStatus = (searchParams.get("status") ?? "all") as
    | InvoiceStatus
    | "all";
  const currentSource = (searchParams.get("source") ?? "all") as
    | InvoiceSource
    | "all";
  const currentDuplicateStatus = (searchParams.get("duplicateStatus") ?? "all") as
    | DuplicateStatus
    | "all";
  const currentVendor = searchParams.get("vendor") ?? "";
  const currentDateFrom = searchParams.get("dateFrom") ?? "";
  const currentDateTo = searchParams.get("dateTo") ?? "";
  const urlSearch = searchParams.get("search") ?? "";

  /** Build a new URL with updated params and navigate. */
  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());

      for (const [key, val] of Object.entries(updates)) {
        if (val === null || val === "" || val === "all") {
          params.delete(key);
        } else {
          params.set(key, val);
        }
      }

      // Reset to page 1 whenever filters change
      params.delete("page");

      const qs = params.toString();
      const url = qs ? `${pathname}?${qs}` : pathname;
      startTransition(() => {
        router.push(url, { scroll: false });
      });
    },
    [pathname, router, searchParams, startTransition]
  );

  const handleStatusChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      updateParams({ status: e.target.value });
    },
    [updateParams]
  );

  const handleSourceChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      updateParams({ source: e.target.value });
    },
    [updateParams]
  );

  const handleDuplicateChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      updateParams({ duplicateStatus: e.target.value });
    },
    [updateParams]
  );

  const handleSearch = useCallback(
    (value: string) => {
      updateParams({ search: value || null });
    },
    [updateParams]
  );

  const handleVendorChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      updateParams({ vendor: e.target.value });
    },
    [updateParams]
  );

  const handleDateFromChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      updateParams({ dateFrom: e.target.value });
    },
    [updateParams]
  );

  const handleDateToChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      updateParams({ dateTo: e.target.value });
    },
    [updateParams]
  );

  return (
    <div className="flex flex-wrap items-center gap-3">
      {/* Search input -- key resets local state when URL changes externally */}
      <SearchInput
        key={urlSearch}
        defaultValue={urlSearch}
        onSearch={handleSearch}
        disabled={isPending}
      />

      <input
        type="text"
        value={currentVendor}
        onChange={handleVendorChange}
        disabled={isPending}
        placeholder="Filter vendor..."
        aria-label="Filter by vendor"
        className="h-9 min-w-[180px] rounded-md border border-input bg-transparent px-3 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
      />

      {/* Status filter */}
      <select
        name="invoice_status"
        value={currentStatus}
        onChange={handleStatusChange}
        aria-label="Filter by status"
        className="h-9 rounded-md border border-input bg-transparent px-3 text-sm text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
      >
        {STATUS_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      {/* Source filter */}
      <select
        name="invoice_source"
        value={currentSource}
        onChange={handleSourceChange}
        aria-label="Filter by source"
        className="h-9 rounded-md border border-input bg-transparent px-3 text-sm text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
      >
        {SOURCE_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      {/* Duplicate status filter */}
      <select
        name="invoice_duplicate_status"
        value={currentDuplicateStatus}
        onChange={handleDuplicateChange}
        aria-label="Filter by duplicate status"
        className="h-9 rounded-md border border-input bg-transparent px-3 text-sm text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
      >
        {DUPLICATE_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      <input
        type="date"
        value={currentDateFrom}
        onChange={handleDateFromChange}
        disabled={isPending}
        aria-label="Filter from invoice date"
        className="h-9 rounded-md border border-input bg-transparent px-3 text-sm text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
      />

      <input
        type="date"
        value={currentDateTo}
        onChange={handleDateToChange}
        disabled={isPending}
        aria-label="Filter to invoice date"
        className="h-9 rounded-md border border-input bg-transparent px-3 text-sm text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
      />
    </div>
  );
}
