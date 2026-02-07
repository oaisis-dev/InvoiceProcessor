"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Search, SlidersHorizontal } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { ConfidenceBadge } from "@/components/ui/confidence-badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiFetch } from "@/lib/api";
import { formatStatusLabel, statusToVariant } from "@/lib/invoice-status";
import type {
  ProcessingHistoryRecord,
  InvoiceStatus,
} from "@/types/contracts";

type TabFilter = "All" | InvoiceStatus;

const TABS: TabFilter[] = [
  "All",
  "uploaded",
  "queued",
  "processing",
  "ready_for_review",
  "failed",
  "cancelled",
  "approved",
  "exported",
];

function formatAmount(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return "--";
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) {
    return "--";
  }
  return new Date(dateStr).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatTimestamp(dateStr: string | null | undefined): string {
  if (!dateStr) {
    return "--";
  }
  const date = new Date(dateStr);
  return `${date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })} ${date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

function useProcessingHistory() {
  const [records, setRecords] = useState<ProcessingHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchData() {
      try {
        const response = await apiFetch<ProcessingHistoryRecord[]>(
          "/api/processing-history"
        );
        setRecords(response.data);
      } catch {
        // API errors are already handled by apiFetch
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, []);

  return { records, loading };
}

function TableSkeleton() {
  return (
    <GlassCard>
      <div className="p-[25px]">
        <div className="flex gap-4 border-b border-border-input pb-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-4 w-20" />
          ))}
        </div>
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex gap-4 py-5">
            {Array.from({ length: 8 }).map((_, j) => (
              <Skeleton key={j} className="h-4 w-20" />
            ))}
          </div>
        ))}
      </div>
    </GlassCard>
  );
}

export default function ProcessingHistoryPage() {
  const { records, loading } = useProcessingHistory();
  const [activeTab, setActiveTab] = useState<TabFilter>("All");
  const [search, setSearch] = useState("");

  const handleSearch = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearch(e.target.value);
    },
    []
  );

  const filteredRecords = useMemo(() => {
    let result = records;

    if (activeTab !== "All") {
      result = result.filter((r) => r.status === activeTab);
    }

    if (search.trim()) {
      const query = search.toLowerCase();
          result = result.filter(
            (r) =>
              r.invoice_id.toLowerCase().includes(query) ||
              (r.vendor_name ?? "").toLowerCase().includes(query)
          );
    }

    return result;
  }, [records, activeTab, search]);

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-[24px] font-semibold leading-[32px] tracking-[0.07px] text-text-primary">
            Processing History
          </h2>
          <p className="mt-1 text-[14px] leading-[20px] tracking-[-0.15px] text-text-secondary">
            View and manage all processed invoices
          </p>
        </div>
        <button
          type="button"
          className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-border-input bg-bg-page px-3 text-[14px] font-medium tracking-[-0.15px] text-text-primary transition-colors hover:bg-primary-05"
        >
          <Download className="size-4" aria-hidden="true" />
          Export Logs
        </button>
      </div>

      {/* Filter bar */}
      <GlassCard className="p-[25px]">
        <div className="flex items-center justify-between gap-4">
          <div className="relative flex-1 max-w-[578px]">
            <Search
              className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-secondary"
              aria-hidden="true"
            />
            <input
              type="text"
              placeholder="Search by invoice ID or vendor..."
              value={search}
              onChange={handleSearch}
              aria-label="Search by invoice ID or vendor"
              className="h-9 w-full rounded-[var(--radius-sm)] border border-border-input bg-white pl-10 pr-3 text-[14px] leading-[20px] tracking-[-0.15px] text-text-primary placeholder:text-text-secondary outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary/30"
            />
          </div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-border-input bg-bg-page">
              <SlidersHorizontal
                className="size-4 text-text-secondary"
                aria-hidden="true"
              />
            </div>
            <div role="group" aria-label="Filter by status" className="flex items-center gap-2">
              {TABS.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  data-active={activeTab === tab ? "true" : "false"}
                  aria-pressed={activeTab === tab}
                  onClick={() => setActiveTab(tab)}
                  className={`inline-flex h-8 cursor-pointer items-center rounded-[var(--radius-sm)] px-3 text-[14px] font-medium tracking-[-0.15px] transition-colors ${
                    activeTab === tab
                      ? "bg-primary text-white shadow-[var(--shadow-button)]"
                      : "border border-border-input bg-bg-page text-text-primary hover:bg-primary-05"
                  }`}
                >
                  {tab === "All" ? "All" : formatStatusLabel(tab)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </GlassCard>

      {/* Data table */}
      {loading ? (
        <TableSkeleton />
      ) : filteredRecords.length === 0 ? (
        <GlassCard className="p-[25px]">
          <p className="text-center text-[14px] text-text-secondary">
            No processing history found
          </p>
        </GlassCard>
      ) : (
        <GlassCard>
          <div className="p-[25px]">
            <Table>
              <TableHeader>
                <TableRow className="border-b border-border-input hover:bg-transparent">
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Invoice ID
                  </TableHead>
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Vendor
                  </TableHead>
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Invoice Date
                  </TableHead>
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Processed
                  </TableHead>
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Amount
                  </TableHead>
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Confidence
                  </TableHead>
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Status
                  </TableHead>
                  <TableHead className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary">
                    Destination
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRecords.map((record) => (
                  <TableRow
                    key={record.id}
                    className="border-b border-border-table hover:bg-primary-05"
                  >
                    <TableCell className="text-[14px] font-medium text-text-primary">
                      {record.invoice_id}
                    </TableCell>
                    <TableCell className="text-[14px] text-text-primary">
                      {record.vendor_name ?? "--"}
                    </TableCell>
                    <TableCell className="text-[14px] text-text-secondary">
                      {formatDate(record.invoice_date)}
                    </TableCell>
                    <TableCell className="text-[14px] text-text-secondary">
                      {formatTimestamp(record.processed_at)}
                    </TableCell>
                    <TableCell className="text-[14px] font-medium text-text-primary">
                      {formatAmount(record.total_amount)}
                    </TableCell>
                    <TableCell>
                      {record.confidence ? (
                        <ConfidenceBadge level={record.confidence} />
                      ) : (
                        <span className="text-[12px] text-text-secondary">--</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge variant={statusToVariant(record.status)}>
                        {formatStatusLabel(record.status)}
                      </StatusBadge>
                    </TableCell>
                    <TableCell className="text-[14px] text-text-secondary">
                      {record.destination ?? "---"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </GlassCard>
      )}
    </div>
  );
}
