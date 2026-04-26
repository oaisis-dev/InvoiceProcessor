import type { InboxInvoiceItem } from "@/components/inbox/inbox-item";

export function parseVendorName(item: InboxInvoiceItem): string {
  if (item.invoice?.vendor_name) return item.invoice.vendor_name;
  if (item.vendor_name) return item.vendor_name;
  if (item.ingestion?.display_name) return item.ingestion.display_name;
  const filename = item.filename ?? "";
  const match = filename.match(/^invoice_(.+?)_\d+\.pdf$/i);
  if (match?.[1]) return match[1];
  const raw = item.ingestion?.from_email || filename;
  const emailMatch = raw.match(/^(.+?)\s*<[^>]+>$/);
  if (emailMatch?.[1]) return emailMatch[1].trim();
  if (raw.includes("@")) return raw.split("@")[0] ?? raw;
  return raw || "Unknown";
}

export function toNumber(value: unknown): number | null {
  if (typeof value === "number" && !Number.isNaN(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isNaN(n) ? null : n;
  }
  return null;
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

export function getOcrAmount(item: InboxInvoiceItem): number | null {
  const invoice = item.invoice;
  if (!invoice) return null;
  if (invoice.total_amount != null) return invoice.total_amount;

  // Phase 0b: normalized_document.details is the canonical home for invoice-level amounts.
  // Legacy fallbacks kept for rows predating migration 0057.
  const details = readNestedRecord(invoice.normalized_document ?? null, "details");
  const rawExtraction = invoice.raw_extraction ?? null;
  const rawSummary = readNestedRecord(rawExtraction, "summary");
  const rawHeader = readNestedRecord(rawExtraction, "header");
  const metadataInfo = readNestedRecord(invoice.metadata ?? null, "Invoice Information");

  return (
    readRecordNumber(details, "total_amount") ??
    readRecordNumber(details, "subtotal_amount") ??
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

export function resolveItemAmount(item: InboxInvoiceItem): number | null {
  return getOcrAmount(item) ?? toNumber(item.amount) ?? toNumber(item.ingestion?.amount);
}

export function statusLabel(status: string): string {
  // Email attachment / ingestion statuses
  if (status === "completed") return "Completed";
  if (status === "pending") return "Pending";
  if (status === "processing") return "Processing";
  if (status === "failed") return "Failed";
  if (status === "other") return "Other";
  // Invoice pipeline statuses (shown when attachment is linked to an invoice)
  if (status === "uploaded" || status === "queued") return "Queued";
  if (status === "ready_for_review") return "In Review";
  if (status === "approved") return "Approved";
  if (status === "pushed_to_excel") return "In Excel";
  if (status === "needs_manual_review") return "Needs Review";
  return status;
}
