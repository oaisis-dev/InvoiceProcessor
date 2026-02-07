"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  SlidersHorizontal,
  FileText,
  MoreVertical,
  Eye,
  Download,
} from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api";
import { formatStatusLabel, statusToVariant } from "@/lib/invoice-status";
import type { InvoiceSummary } from "@/types/contracts";

function formatCurrency(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) {
    return "--";
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(amount);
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

function InvoiceCardSkeleton() {
  return (
    <GlassCard className="flex flex-col gap-4 p-6">
      <div className="flex items-start justify-between">
        <Skeleton className="size-12 rounded-[var(--radius-md)]" />
        <Skeleton className="size-6 rounded-[var(--radius-md)]" />
      </div>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-7 w-36" />
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-5 w-20" />
      </div>
      <div className="flex items-center justify-between border-t border-[var(--border-input)] pt-3">
        <Skeleton className="h-7 w-24" />
        <Skeleton className="h-6 w-16 rounded-full" />
      </div>
      <div className="flex gap-2">
        <Skeleton className="h-8 flex-1 rounded-[var(--radius-sm)]" />
        <Skeleton className="h-8 flex-1 rounded-[var(--radius-sm)]" />
      </div>
    </GlassCard>
  );
}

export default function InvoicesPage() {
  const router = useRouter();
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const fetchInvoices = useCallback(async (query: string) => {
    setLoading(true);
    try {
      const path = query
        ? `/api/v1/invoices?search=${encodeURIComponent(query)}`
        : "/api/v1/invoices";
      const response = await apiFetch<InvoiceSummary[]>(path);
      setInvoices(response.data);
    } catch {
      setInvoices([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInvoices(search);
  }, [search, fetchInvoices]);

  return (
    <div className="flex flex-col gap-6">
      {/* Page header */}
      <div>
        <h2 className="text-[var(--text-2xl)] font-semibold leading-8 tracking-wide text-[var(--text-primary)]">
          All Invoices
        </h2>
        <p className="text-[var(--text-sm)] leading-5 tracking-normal text-[var(--text-secondary)]">
          View and manage all invoices
        </p>
      </div>

      {/* Search and filters bar */}
      <GlassCard className="px-6 py-6">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]"
              size={16}
              aria-hidden="true"
            />
            <input
              type="text"
              placeholder="Search invoices..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-input)] bg-white py-1 pl-10 pr-3 text-[var(--text-sm)] tracking-normal text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
              aria-label="Search invoices"
            />
          </div>
          <button
            type="button"
            className="flex h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-input)] bg-[var(--bg-page)] px-3 text-[var(--text-sm)] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--primary-05)]"
            aria-label="Filters"
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            Filters
          </button>
        </div>
      </GlassCard>

      {/* Invoice cards grid */}
      {loading ? (
        <div
          data-slot="invoices-grid"
          className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3"
        >
          {Array.from({ length: 6 }).map((_, i) => (
            <InvoiceCardSkeleton key={i} />
          ))}
        </div>
      ) : invoices.length === 0 ? (
        <div
          data-slot="invoices-grid"
          className="flex flex-col items-center justify-center py-16 text-[var(--text-secondary)]"
        >
          <FileText size={48} className="mb-4 opacity-40" aria-hidden="true" />
          <p className="text-base font-medium">No invoices found</p>
          <p className="text-sm">
            Try adjusting your search or upload new invoices
          </p>
        </div>
      ) : (
        <div
          data-slot="invoices-grid"
          className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3"
        >
          {invoices.map((invoice) => (
            <GlassCard
              key={invoice.id}
              className="flex flex-col gap-4 p-6"
            >
              {/* Card header: icon + menu */}
              <div className="flex items-start justify-between">
                <div
                  data-slot="invoice-doc-icon"
                  className="flex size-12 items-center justify-center rounded-[var(--radius-md)] bg-[var(--primary-10)]"
                >
                  <FileText
                    size={24}
                    className="text-[var(--primary)]"
                    aria-hidden="true"
                  />
                </div>
                <button
                  type="button"
                  data-slot="invoice-menu-button"
                  className="-m-2 flex size-10 cursor-pointer items-center justify-center rounded-[var(--radius-md)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--primary-05)]"
                  aria-label={`Options for ${invoice.invoice_id}`}
                >
                  <MoreVertical size={16} aria-hidden="true" />
                </button>
              </div>

              {/* Invoice info */}
              <div className="flex flex-col gap-2">
                <h3 className="text-[var(--text-lg)] font-semibold leading-7 tracking-tight text-[var(--text-primary)]">
                  {invoice.invoice_id}
                </h3>
                <p className="text-[var(--text-sm)] leading-5 tracking-normal text-[var(--text-secondary)]">
                  {invoice.vendor_name ?? "--"}
                </p>
                <p className="text-[var(--text-sm)] leading-5 tracking-normal text-[var(--text-secondary)]">
                  {formatDate(invoice.invoice_date)}
                </p>
              </div>

              {/* Amount + Status */}
              <div className="flex items-center justify-between border-t border-[var(--border-input)] pt-3">
                <span className="text-[var(--text-lg)] font-semibold leading-7 tracking-tight text-[var(--text-primary)]">
                  {formatCurrency(invoice.total_amount)}
                </span>
                <StatusBadge variant={statusToVariant(invoice.status)}>
                  {formatStatusLabel(invoice.status)}
                </StatusBadge>
              </div>

              {/* Action buttons */}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => router.push(`/invoices/${invoice.id}`)}
                  className="flex h-8 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-input)] bg-[var(--bg-page)] text-[var(--text-sm)] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--primary-05)]"
                >
                  <Eye size={16} aria-hidden="true" />
                  View
                </button>
                <button
                  type="button"
                  className="flex h-8 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-input)] bg-[var(--bg-page)] text-[var(--text-sm)] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--primary-05)]"
                >
                  <Download size={16} aria-hidden="true" />
                  Export
                </button>
              </div>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
}
