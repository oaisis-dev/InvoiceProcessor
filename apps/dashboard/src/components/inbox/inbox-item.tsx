"use client";

import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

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

function parseVendorName(item: InboxInvoiceItem): string {
  // Use invoice vendor name if available (linked invoice record)
  if (item.invoice?.vendor_name) return item.invoice.vendor_name;
  // Use OCR-extracted vendor name from attachment classification
  if (item.vendor_name) return item.vendor_name;
  // Use OCR-extracted display_name from ingestion (worker always saves this)
  if (item.ingestion?.display_name) return item.ingestion.display_name;
  // Parse from filename (e.g., "invoice_Aaron Bergman_36259.pdf" → "Aaron Bergman")
  const filename = item.filename ?? "";
  const match = filename.match(/^invoice_(.+?)_\d+\.pdf$/i);
  if (match?.[1]) return match[1];
  // Parse from from_email
  const raw = item.ingestion?.from_email || filename;
  const emailMatch = raw.match(/^(.+?)\s*<[^>]+>$/);
  if (emailMatch?.[1]) return emailMatch[1].trim();
  if (raw.includes("@")) return raw.split("@")[0] ?? raw;
  return raw || "Unknown";
}

function readRecordNumber(
  record: Record<string, unknown> | null | undefined,
  key: string,
): number | null {
  const value = record?.[key];
  return typeof value === "number" ? value : null;
}

function readNestedRecord(
  record: Record<string, unknown> | null | undefined,
  key: string,
): Record<string, unknown> | null {
  const value = record?.[key];
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function getOcrAmount(item: InboxInvoiceItem): number | null {
  const invoice = item.invoice;
  if (!invoice) return null;
  if (invoice.total_amount != null) return invoice.total_amount;

  const rawExtraction = invoice.raw_extraction ?? null;
  const rawSummary = readNestedRecord(rawExtraction, "summary");
  const rawHeader = readNestedRecord(rawExtraction, "header");
  const metadataInfo = readNestedRecord(invoice.metadata ?? null, "Invoice Information");

  return (
    readRecordNumber(rawSummary, "total") ??
    readRecordNumber(rawHeader, "total_amount") ??
    readRecordNumber(rawHeader, "total") ??
    readRecordNumber(metadataInfo, "total") ??
    readRecordNumber(rawSummary, "subtotal") ??
    readRecordNumber(rawHeader, "subtotal") ??
    readRecordNumber(metadataInfo, "subtotal") ??
    null
  );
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

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && !Number.isNaN(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isNaN(n) ? null : n;
  }
  return null;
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
          <StatusBadge status={item.status} />
        </div>
      </div>
    </button>
  );
}
