import type { InvoiceStatus } from "@/types/contracts";

export const statusLabels: Record<InvoiceStatus, string> = {
  uploaded: "Uploaded",
  queued: "Queued",
  processing: "Processing",
  ready_for_review: "Ready for Review",
  failed: "Failed",
  cancelled: "Cancelled",
  approved: "Approved",
  exported: "Exported",
};

export const statusVariants: Record<
  InvoiceStatus,
  "success" | "warning" | "error"
> = {
  uploaded: "warning",
  queued: "warning",
  processing: "warning",
  ready_for_review: "success",
  failed: "error",
  cancelled: "error",
  approved: "success",
  exported: "success",
};

const terminalStatuses = new Set<InvoiceStatus>([
  "ready_for_review",
  "failed",
  "cancelled",
  "approved",
  "exported",
]);

export function isTerminalStatus(status: InvoiceStatus): boolean {
  return terminalStatuses.has(status);
}

export function formatStatusLabel(status: InvoiceStatus): string {
  return statusLabels[status] ?? status;
}

export function statusToVariant(status: InvoiceStatus): "success" | "warning" | "error" {
  return statusVariants[status] ?? "warning";
}
