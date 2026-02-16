import type {
  InvoiceStatus,
  ProcessingStage,
} from "@/types/database";

type BadgeVariant = "success" | "warning" | "error";

export const INVOICE_STATUSES: InvoiceStatus[] = [
  "uploaded",
  "queued",
  "processing",
  "ready_for_review",
  "failed",
  "cancelled",
  "approved",
  "exported",
];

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

export const statusVariants: Record<InvoiceStatus, BadgeVariant> = {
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

export function statusToVariant(status: InvoiceStatus): BadgeVariant {
  return statusVariants[status] ?? "warning";
}

export function isNonTerminalStatus(status: InvoiceStatus): boolean {
  return !isTerminalStatus(status);
}

const stageProgressFallback: Record<ProcessingStage, number> = {
  rotate_pdf: 25,
  ocr: 45,
  extraction: 65,
  duplicate_check: 80,
  validation: 90,
  classification: 95,
};

const statusProgressFallback: Record<InvoiceStatus, number> = {
  uploaded: 5,
  queued: 15,
  processing: 30,
  ready_for_review: 100,
  failed: 100,
  cancelled: 100,
  approved: 100,
  exported: 100,
};

export function resolveStatusProgress(
  status: InvoiceStatus,
  progress?: number | null,
  stage?: ProcessingStage | null
): number {
  if (typeof progress === "number" && Number.isFinite(progress)) {
    return Math.max(0, Math.min(100, progress));
  }
  if (stage && stage in stageProgressFallback) {
    return stageProgressFallback[stage];
  }
  return statusProgressFallback[status] ?? 0;
}
