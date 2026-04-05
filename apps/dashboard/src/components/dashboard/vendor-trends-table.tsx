import Link from "next/link";
import { Building2, ArrowRight, TrendingUp } from "lucide-react";
import {
  GlassCard,
  GlassCardHeader,
  GlassCardContent,
} from "@/components/ui/glass-card";
import { formatCurrency } from "@/lib/format";
import type { VendorSpend } from "@/types/analytics";

interface VendorTrendsTableProps {
  data: VendorSpend[];
}

export function VendorTrendsTable({ data }: VendorTrendsTableProps) {
  const vendors = data.slice(0, 5);

  return (
    <GlassCard>
      <GlassCardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-[10px] bg-[var(--primary)]/8">
              <Building2 className="size-4 text-[var(--primary)]" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                Top Vendors
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                By total spend
              </p>
            </div>
          </div>
          <Link
            href="/invoices"
            className="flex items-center gap-1 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            See all
            <ArrowRight className="size-3" aria-hidden="true" />
          </Link>
        </div>
      </GlassCardHeader>
      <GlassCardContent>
        {vendors.length === 0 ? (
          <p className="py-4 text-center text-[13px] text-[var(--text-secondary)]">
            No vendor data yet
          </p>
        ) : (
          <div className="flex flex-col">
            {/* Table header */}
            <div className="flex items-center border-b border-[var(--border-table)] pb-2 text-[12px] font-medium text-[var(--text-secondary)]">
              <span className="flex-1">Vendor</span>
              <span className="w-24 text-right">Spend</span>
              <span className="w-20 text-right">% Total</span>
            </div>
            {/* Table rows */}
            {vendors.map((vendor) => (
              <Link
                key={vendor.vendor_name}
                href={`/invoices?search=${encodeURIComponent(vendor.vendor_name)}`}
                className="flex items-center border-b border-[var(--border-table)] py-3 transition-colors last:border-b-0 hover:bg-[var(--primary)]/3"
              >
                <div className="min-w-0 flex-1">
                  <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                    {vendor.vendor_name}
                  </span>
                  <span className="ml-2 text-[11px] text-[var(--text-secondary)]">
                    {vendor.invoice_count} inv.
                  </span>
                </div>
                <span className="w-24 text-right text-[13px] font-medium text-[var(--text-primary)]">
                  {formatCurrency(vendor.total_amount)}
                </span>
                <span className="flex w-20 items-center justify-end gap-1 text-[12px] text-[var(--sparkline-positive)]">
                  <TrendingUp className="size-3" aria-hidden="true" />
                  {vendor.pct_of_total.toFixed(1)}%
                </span>
              </Link>
            ))}
          </div>
        )}
      </GlassCardContent>
    </GlassCard>
  );
}
