"use client";

import { useEffect, useRef, useState } from "react";
import { ReceiptText } from "lucide-react";
import { cn } from "@/lib/utils";

type DatePreset = "today" | "week" | "month" | "year" | "custom";

interface ValueBreakdown {
  totalValue: number;
  totalCount: number;
  approved: { value: number; count: number };
  pending: { value: number; count: number };
  processing: { value: number; count: number };
}

const EMPTY: ValueBreakdown = {
  totalValue: 0,
  totalCount: 0,
  approved: { value: 0, count: 0 },
  pending: { value: 0, count: 0 },
  processing: { value: 0, count: 0 },
};

const PRESETS: { key: DatePreset; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "week", label: "This Week" },
  { key: "month", label: "This Month" },
  { key: "year", label: "This Year" },
  { key: "custom", label: "Custom" },
];

function getRange(preset: DatePreset): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString();
  const start = new Date(now);

  switch (preset) {
    case "today":
      start.setHours(0, 0, 0, 0);
      break;
    case "week": {
      const day = start.getDay();
      const diff = day === 0 ? 6 : day - 1; // Monday-based
      start.setDate(start.getDate() - diff);
      start.setHours(0, 0, 0, 0);
      break;
    }
    case "month":
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      break;
    case "year":
      start.setMonth(0, 1);
      start.setHours(0, 0, 0, 0);
      break;
    default:
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      break;
  }

  return { from: start.toISOString(), to };
}

const fmtCurrency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format;

const fmtCompact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
}).format;

interface InvoiceValueCardProps {
  /** Server-prefetched data for the default "month" preset. */
  initialData?: ValueBreakdown;
}

export function InvoiceValueCard({ initialData }: InvoiceValueCardProps) {
  const [preset, setPreset] = useState<DatePreset>("month");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [data, setData] = useState<ValueBreakdown>(initialData ?? EMPTY);
  const [loading, setLoading] = useState(!initialData);

  // Cache results so revisiting a preset is instant
  const cacheRef = useRef<Map<string, ValueBreakdown>>(new Map());
  // Abort controller to cancel stale in-flight requests
  const abortRef = useRef<AbortController | null>(null);

  // Seed the cache with server data
  useEffect(() => {
    if (initialData && !cacheRef.current.has("month")) {
      cacheRef.current.set("month", initialData);
    }
  }, [initialData]);

  useEffect(() => {
    let cacheKey: string;
    let from: string;
    let to: string;

    if (preset === "custom") {
      if (!customFrom || !customTo) return;
      from = new Date(customFrom).toISOString();
      to = new Date(customTo + "T23:59:59").toISOString();
      cacheKey = `custom:${customFrom}:${customTo}`;
    } else {
      // Skip fetch on mount if we already have server data for the default preset
      if (preset === "month" && initialData && data === initialData) return;
      const range = getRange(preset);
      from = range.from;
      to = range.to;
      cacheKey = preset;
    }

    // Return cached result instantly
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setData(cached);
      setLoading(false);
      return;
    }

    // Cancel any in-flight request
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    const params = new URLSearchParams({ from, to });
    fetch(`/api/invoices/total-value?${params}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: ValueBreakdown | null) => {
        if (json && !controller.signal.aborted) {
          cacheRef.current.set(cacheKey, json);
          setData(json);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [preset, customFrom, customTo, initialData, data]);

  const barTotal = data.totalValue || 1;
  const approvedPct = (data.approved.value / barTotal) * 100;
  const pendingPct = (data.pending.value / barTotal) * 100;
  const processingPct = (data.processing.value / barTotal) * 100;

  return (
    <section
      aria-labelledby="invoice-value-heading"
      className="flex h-full flex-col rounded-xl border border-border bg-card shadow-sm"
    >
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-border px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ReceiptText className="size-4" strokeWidth={2.75} aria-hidden="true" />
          </div>
          <h2
            id="invoice-value-heading"
            className="text-lg font-semibold text-foreground"
          >
            Invoices Processed
          </h2>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-1 rounded-lg bg-muted/50 p-1">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              onClick={() => setPreset(p.key)}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                preset === p.key
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
      </header>

      {/* Custom date range inputs */}
      {preset === "custom" && (
        <div className="flex items-center gap-3 border-b border-border px-6 py-3">
          <label className="text-xs text-muted-foreground">From</label>
          <input
            type="date"
            value={customFrom}
            onChange={(e) => setCustomFrom(e.target.value)}
            className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
          />
          <label className="text-xs text-muted-foreground">To</label>
          <input
            type="date"
            value={customTo}
            onChange={(e) => setCustomTo(e.target.value)}
            className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
          />
        </div>
      )}

      {/* Body */}
      <div className="px-6 py-6">
        {/* Big total */}
        <div className="flex items-baseline gap-3">
          <span
            className={cn(
              "text-3xl font-bold tabular-nums text-foreground transition-opacity",
              loading && "opacity-40",
            )}
          >
            {fmtCurrency(data.totalValue)}
          </span>
          <span className="text-sm text-muted-foreground">
            from{" "}
            <span className="font-medium tabular-nums text-foreground">
              {data.totalCount}
            </span>{" "}
            {data.totalCount === 1 ? "invoice" : "invoices"}
          </span>
        </div>

        {/* Breakdown bar */}
        {data.totalValue > 0 && (
          <div className="mt-5">
            <div className="flex h-7 w-full gap-1">
              {approvedPct > 0 && (
                <div
                  className="relative overflow-hidden bg-emerald-500 transition-all duration-500 first:rounded-l-lg last:rounded-r-lg"
                  style={{ width: `${approvedPct}%` }}
                >
                  <div className="absolute inset-0 opacity-30" style={{
                    backgroundImage: "repeating-linear-gradient(135deg, transparent, transparent 3px, rgba(255,255,255,0.4) 3px, rgba(255,255,255,0.4) 6px)",
                  }} />
                </div>
              )}
              {pendingPct > 0 && (
                <div
                  className="relative overflow-hidden bg-amber-400 transition-all duration-500 first:rounded-l-lg last:rounded-r-lg"
                  style={{ width: `${pendingPct}%` }}
                >
                  <div className="absolute inset-0 opacity-30" style={{
                    backgroundImage: "repeating-linear-gradient(135deg, transparent, transparent 3px, rgba(255,255,255,0.4) 3px, rgba(255,255,255,0.4) 6px)",
                  }} />
                </div>
              )}
              {processingPct > 0 && (
                <div
                  className="relative overflow-hidden bg-blue-400 transition-all duration-500 first:rounded-l-lg last:rounded-r-lg"
                  style={{ width: `${processingPct}%` }}
                >
                  <div className="absolute inset-0 opacity-30" style={{
                    backgroundImage: "repeating-linear-gradient(135deg, transparent, transparent 3px, rgba(255,255,255,0.4) 3px, rgba(255,255,255,0.4) 6px)",
                  }} />
                </div>
              )}
            </div>

            {/* Legend */}
            <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
              <BreakdownStat
                label="Approved"
                value={data.approved.value}
                count={data.approved.count}
                dotClass="bg-emerald-500"
              />
              <BreakdownStat
                label="Pending Review"
                value={data.pending.value}
                count={data.pending.count}
                dotClass="bg-amber-400"
              />
              <BreakdownStat
                label="Processing"
                value={data.processing.value}
                count={data.processing.count}
                dotClass="bg-blue-400"
              />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function BreakdownStat({
  label,
  value,
  count,
  dotClass,
}: {
  label: string;
  value: number;
  count: number;
  dotClass: string;
}) {
  return (
    <div className="flex items-start gap-2">
      <div className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", dotClass)} />
      <div>
        <p className="text-sm font-semibold tabular-nums text-foreground">
          {fmtCompact(value)}
        </p>
        <p className="text-xs text-muted-foreground">
          {label} ({count})
        </p>
      </div>
    </div>
  );
}
