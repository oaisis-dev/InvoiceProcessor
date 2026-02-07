"use client";

import { useEffect, useState } from "react";
import {
  FileText,
  FileCheck,
  DollarSign,
  Clock,
  TrendingUp,
  TrendingDown,
} from "lucide-react";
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
import type { DashboardStats, InvoiceSummary } from "@/types/contracts";

function useDashboardData() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [invoices, setInvoices] = useState<InvoiceSummary[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchData() {
      try {
        const [statsResponse, invoicesResponse] = await Promise.all([
          apiFetch<DashboardStats>("/api/v1/dashboard/stats"),
          apiFetch<InvoiceSummary[]>("/api/v1/invoices?limit=5"),
        ]);
        setStats(statsResponse.data);
        setInvoices(invoicesResponse.data);
      } catch {
        // API errors are already handled by apiFetch
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, []);

  return { stats, invoices, loading };
}

function formatCurrency(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return "--";
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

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

interface StatCardProps {
  label: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
  trend?: "up" | "down" | "neutral";
}

function StatCard({ label, value, subtitle, icon, trend }: StatCardProps) {
  return (
    <GlassCard className="p-[25px]">
      <div className="flex items-start justify-between">
        <div className="flex flex-col gap-2">
          <span className="text-[14px] text-text-secondary">{label}</span>
          <span className="text-[30px] font-semibold leading-[36px] tracking-[0.4px] text-text-primary">
            {value}
          </span>
          <div className="flex items-center gap-1">
            {trend === "up" && (
              <TrendingUp className="size-3 text-primary" aria-hidden="true" />
            )}
            {trend === "down" && (
              <TrendingDown
                className="size-3 text-primary"
                aria-hidden="true"
              />
            )}
            <span className="text-[12px] text-text-secondary">{subtitle}</span>
          </div>
        </div>
        <div className="flex size-12 items-center justify-center rounded-[12px] bg-primary-10">
          {icon}
        </div>
      </div>
    </GlassCard>
  );
}

function StatCardSkeleton() {
  return (
    <GlassCard className="p-[25px]">
      <div className="flex items-start justify-between">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-9 w-16" />
          <Skeleton className="h-3 w-32" />
        </div>
        <Skeleton className="size-12 rounded-[12px]" />
      </div>
    </GlassCard>
  );
}

function TableSkeleton() {
  return (
    <GlassCard>
      <div className="px-6 pt-6 pb-4">
        <Skeleton className="mb-2 h-5 w-36" />
        <Skeleton className="h-4 w-56" />
      </div>
      <div className="px-6 pb-6">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex gap-4 py-4">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-14" />
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </div>
    </GlassCard>
  );
}

export default function DashboardPage() {
  const { stats, invoices, loading } = useDashboardData();

  return (
    <div className="flex flex-col gap-6">
      {/* Stat Cards Grid */}
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {loading || !stats ? (
          <>
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
          </>
        ) : (
          <>
            <StatCard
              label="Total Invoices"
              value={stats.total_invoices.toLocaleString()}
              subtitle="All time"
              icon={
                <FileText
                  className="size-6 text-primary"
                  aria-hidden="true"
                />
              }
              trend="neutral"
            />
            <StatCard
              label="Processed Today"
              value={stats.processed_today.toLocaleString()}
              subtitle={`${stats.pending_review} pending review`}
              icon={
                <FileCheck
                  className="size-6 text-primary"
                  aria-hidden="true"
                />
              }
              trend="neutral"
            />
            <StatCard
              label="Total Amount"
              value={formatCurrency(stats.total_amount)}
              subtitle="Sum of invoice totals"
              icon={
                <DollarSign
                  className="size-6 text-primary"
                  aria-hidden="true"
                />
              }
              trend="neutral"
            />
            <StatCard
              label="Avg. Processing Time"
              value={
                stats.avg_processing_time_minutes === null ||
                stats.avg_processing_time_minutes === undefined
                  ? "--"
                  : `${stats.avg_processing_time_minutes} min`
              }
              subtitle="Estimated average"
              icon={
                <Clock className="size-6 text-primary" aria-hidden="true" />
              }
              trend="neutral"
            />
          </>
        )}
      </div>

      {/* Recent Invoices */}
      {loading || !invoices ? (
        <TableSkeleton />
      ) : (
        <GlassCard>
          <div className="px-6 pt-6 pb-2">
            <h2 className="text-[18px] font-semibold text-text-primary">
              Recent Invoices
            </h2>
            <p className="mt-1 text-[14px] text-text-secondary">
              Latest invoice processing activity
            </p>
          </div>
          <div className="px-6 pb-6">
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
                    Date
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
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.map((invoice) => (
                  <TableRow
                    key={invoice.id}
                    className="border-b border-border-table hover:bg-primary-05"
                  >
                    <TableCell className="text-[14px] font-medium text-text-primary">
                      {invoice.invoice_id}
                    </TableCell>
                    <TableCell className="text-[14px] text-text-primary">
                      {invoice.vendor_name ?? "--"}
                    </TableCell>
                    <TableCell className="text-[14px] text-text-secondary">
                      {formatDate(invoice.invoice_date)}
                    </TableCell>
                    <TableCell className="text-[14px] font-medium text-text-primary">
                      {formatAmount(invoice.total_amount)}
                    </TableCell>
                    <TableCell>
                      {invoice.confidence ? (
                        <ConfidenceBadge level={invoice.confidence} />
                      ) : (
                        <span className="text-[12px] text-text-secondary">--</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge variant={statusToVariant(invoice.status)}>
                        {formatStatusLabel(invoice.status)}
                      </StatusBadge>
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
