"use client";

import { cn } from "@/lib/utils";

export interface InboxInvoiceItem {
  id: string;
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
  invoice?: { id: string; status: string; vendor_name: string | null } | null;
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

function parseVendorName(item: InboxInvoiceItem): string {
  // Use invoice vendor name if available
  if (item.invoice?.vendor_name) return item.invoice.vendor_name;
  // Parse from filename (e.g., "invoice_Aaron Bergman_36259.pdf" → "Aaron Bergman")
  const filename = item.filename ?? "";
  const match = filename.match(/^invoice_(.+?)_\d+\.pdf$/i);
  if (match?.[1]) return match[1];
  // Parse from display_name / from_email
  const raw = item.ingestion?.display_name || item.ingestion?.from_email || filename;
  const emailMatch = raw.match(/^(.+?)\s*<[^>]+>$/);
  if (emailMatch?.[1]) return emailMatch[1].trim();
  if (raw.includes("@")) return raw.split("@")[0] ?? raw;
  return raw || "Unknown";
}

function StatusBadge({ status }: { status: string }) {
  const label =
    status === "completed" || status === "queued" ? "Completed" :
    status === "pending" ? "Pending" :
    status === "processing" ? "Processing" :
    status === "failed" ? "Failed" :
    status === "other" ? "Other" : status;

  return (
    <span className="inline-flex items-center rounded-md border border-border px-2 py-0.5 text-[11px] text-muted-foreground leading-5">
      {label}
    </span>
  );
}

export function InboxItem({
  item,
  isSelected,
  isBulkSelected,
  onClick,
}: InboxItemProps) {
  const vendorName = item.vendor_name || parseVendorName(item);
  const amount = item.amount ?? item.ingestion?.amount;
  const currency = item.currency ?? item.ingestion?.currency ?? "$";

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col w-full justify-center border border-border px-4 py-4 text-left text-sm h-[88px] transition-colors",
        (isSelected && !isBulkSelected) || isBulkSelected
          ? "bg-accent"
          : "bg-background hover:bg-accent/50",
      )}
    >
      {/* Row 1: Vendor/filename + Date */}
      <div className="flex items-center w-full">
        <div className="font-semibold text-[14px] text-foreground truncate">
          {vendorName}
        </div>
        <div className="ml-auto shrink-0 text-xs pl-4 text-muted-foreground">
          {formatInboxDate(item.created_at)}
        </div>
      </div>

      {/* Row 2: Amount + Status */}
      <div className="flex items-center w-full mt-2.5">
        <div className="text-[13px] text-muted-foreground">
          {amount != null ? (
            <span>{currency}{Number(amount).toFixed(2)}</span>
          ) : null}
        </div>
        <div className="ml-auto shrink-0">
          <StatusBadge status={item.status} />
        </div>
      </div>
    </button>
  );
}
