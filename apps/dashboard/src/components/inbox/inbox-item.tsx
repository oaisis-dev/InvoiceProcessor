"use client";

import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { parseVendorName, getOcrAmount, toNumber, statusLabel } from "@/lib/inbox-utils";

export interface InboxInvoiceItem {
  id: string;
  invoice_id?: string | null;
  filename: string | null;
  stored_path: string | null;
  status: string;
  created_at: string;
  email_ingestion_id: string;
  vendor_name: string | null;
  amount: number | null;
  currency: string | null;
  invoice_date: string | null;
  invoice_number: string | null;
  is_invoice: boolean | null;
  invoice?: {
    id: string;
    status: string;
    vendor_name: string | null;
    total_amount: number | null;
    raw_extraction?: Record<string, unknown> | null;
    normalized_document?: Record<string, unknown> | null;
    metadata?: Record<string, unknown> | null;
  } | null;
  ingestion?: {
    id: string;
    org_id: string;
    from_email: string | null;
    subject: string | null;
    display_name: string | null;
    amount: number | null;
    currency: string | null;
    status: string;
    created_at: string;
    source: string | null;
  } | null;
}

interface InboxItemProps {
  item: InboxInvoiceItem;
  isSelected: boolean;
  isBulkSelected: boolean;
  onClick: (e: React.MouseEvent) => void;
}

function formatInboxDate(dateStr: string): string {
  const date = new Date(dateStr);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const year = date.getFullYear();
  return `${month}/${day}/${year}`;
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span className="inline-flex items-center rounded-md border border-border px-2 py-0.5 text-[11px] text-muted-foreground leading-5">
      {statusLabel(status)}
    </span>
  );
}

export function InboxItem({
  item,
  isSelected,
  isBulkSelected,
  onClick,
}: InboxItemProps) {
  const vendorName = parseVendorName(item);
  const amount =
    getOcrAmount(item) ??
    toNumber(item.amount) ??
    toNumber(item.ingestion?.amount);
  const currency = item.currency ?? item.ingestion?.currency;
  // Use invoice_date from classification, fall back to email date
  const displayDate = item.invoice_date ?? item.ingestion?.created_at ?? item.created_at;

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col w-full justify-center border border-border px-4 py-4 text-left text-sm h-[88px] transition-colors",
        (isSelected && !isBulkSelected) || isBulkSelected
          ? "bg-primary/10 dark:bg-primary/15 border-primary/30"
          : "bg-background hover:bg-accent/50",
      )}
    >
      {/* Row 1: Vendor/filename + Date */}
      <div className="flex items-center w-full">
        <div className="font-semibold text-[14px] text-foreground truncate">
          {vendorName}
        </div>
        <div className="ml-auto shrink-0 text-xs pl-4 text-muted-foreground">
          {formatInboxDate(displayDate)}
        </div>
      </div>

      {/* Row 2: Amount + Status */}
      <div className="flex items-center w-full mt-2.5">
        <div className="text-[13px] text-muted-foreground">
          {amount != null ? (
            <span>{formatCurrency(amount, currency)}</span>
          ) : (
            <span className="text-muted-foreground/50">$0.00</span>
          )}
        </div>
        <div className="ml-auto shrink-0">
          <StatusBadge status={item.invoice?.status ?? item.status} />
        </div>
      </div>
    </button>
  );
}
