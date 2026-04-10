"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UploadSection } from "@/app/(dashboard)/upload/upload-section";
import { useUploadModal } from "./upload-modal-context";
import { formatCurrency, formatDate } from "@/lib/format";

interface HistoryRow {
  id: string;
  vendor_name: string | null;
  original_filename: string | null;
  total_amount: number | null;
  status: string;
  uploaded_at: string;
}

interface ChartPoint {
  date: string;
  count: number;
}

interface HistoryResponse {
  chart: ChartPoint[];
  history: HistoryRow[];
}

export function UploadModal() {
  const { isOpen, close } = useUploadModal();

  // Pre-fetched once on mount and kept cached; modal opens instantly with
  // data already in hand. Refetches in the background when stale.
  const { data, isLoading: loading } = useQuery<HistoryResponse>({
    queryKey: ["upload-history"],
    queryFn: async () => {
      const res = await fetch("/api/invoices/upload-history");
      if (!res.ok) throw new Error("Failed to load upload history");
      return res.json() as Promise<HistoryResponse>;
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto p-0">
        <div className="p-6">
          <DialogHeader>
            <DialogTitle className="text-xl">Upload invoices</DialogTitle>
          </DialogHeader>
        </div>

        {/* Upload section */}
        <div className="px-6 pb-6">
          <UploadSection />
        </div>

        {/* History chart */}
        <div className="border-t border-[var(--sidebar-border)] px-6 py-6">
          <h3 className="mb-4 text-sm font-semibold text-foreground">
            Upload history (last 30 days)
          </h3>
          <div className="h-[180px] w-full">
            {data && data.chart.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.chart} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--sidebar-border)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 10, fill: "var(--text-secondary)" }}
                    tickFormatter={(value: string) => {
                      const d = new Date(value);
                      return `${d.getMonth() + 1}/${d.getDate()}`;
                    }}
                    stroke="var(--sidebar-border)"
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 10, fill: "var(--text-secondary)" }}
                    stroke="var(--sidebar-border)"
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--bg-card)",
                      border: "1px solid var(--sidebar-border)",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                    labelFormatter={(label) => {
                      const d = new Date(String(label));
                      return d.toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      });
                    }}
                  />
                  <Bar
                    dataKey="count"
                    fill="var(--primary)"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                {loading ? "Loading…" : "No uploads yet"}
              </div>
            )}
          </div>
        </div>

        {/* Full history list */}
        <div className="border-t border-[var(--sidebar-border)] px-6 pb-6 pt-6">
          <h3 className="mb-3 text-sm font-semibold text-foreground">
            Recent uploads ({data?.history.length ?? 0})
          </h3>
          {data && data.history.length > 0 ? (
            <div className="overflow-hidden rounded-lg border border-[var(--sidebar-border)]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--sidebar-border)] bg-[var(--dashboard-panel-muted)]">
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                      Vendor / File
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                      Amount
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                      Status
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                      Uploaded
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.history.map((row) => (
                    <tr
                      key={row.id}
                      className="border-b border-[var(--sidebar-border)] last:border-b-0 hover:bg-[var(--dashboard-panel-muted)]"
                    >
                      <td className="px-3 py-2">
                        <Link
                          href={`/invoices/review?id=${row.id}`}
                          onClick={close}
                          className="font-medium text-foreground hover:underline"
                        >
                          {row.vendor_name ?? row.original_filename ?? "Untitled"}
                        </Link>
                      </td>
                      <td className="px-3 py-2 text-muted-foreground tabular-nums">
                        {row.total_amount != null ? formatCurrency(row.total_amount, "USD") : "—"}
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground capitalize">
                        {row.status.replace(/_/g, " ")}
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">
                        {formatDate(row.uploaded_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-center text-xs text-muted-foreground py-6">
              {loading ? "Loading history…" : "No uploads yet"}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
