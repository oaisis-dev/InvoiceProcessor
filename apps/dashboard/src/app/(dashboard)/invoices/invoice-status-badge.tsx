import { AlertCircle, CheckCircle2 } from "lucide-react";
import type { Invoice, InvoiceStatus } from "@/types/database";

const statusConfig: Record<
  string,
  { label: string; bg: string; text: string; icon: "warning" | "success" | "none" }
> = {
  uploaded: { label: "Uploaded", bg: "bg-stone-100", text: "text-stone-600", icon: "none" },
  queued: { label: "Queued", bg: "bg-amber-50", text: "text-amber-700", icon: "none" },
  processing: { label: "Processing", bg: "bg-blue-50", text: "text-blue-700", icon: "none" },
  ready_for_review: { label: "Ready for review", bg: "bg-emerald-50", text: "text-emerald-700", icon: "success" },
  failed: { label: "Failed", bg: "bg-red-50", text: "text-red-700", icon: "warning" },
  cancelled: { label: "Cancelled", bg: "bg-stone-100", text: "text-stone-500", icon: "none" },
  approved: { label: "Approved", bg: "bg-emerald-50", text: "text-emerald-700", icon: "success" },
  exported_excel: { label: "Excel", bg: "bg-emerald-50", text: "text-emerald-700", icon: "success" },
  exported_download: { label: "Downloaded", bg: "bg-sky-50", text: "text-sky-700", icon: "success" },
  exported: { label: "Exported", bg: "bg-emerald-50", text: "text-emerald-700", icon: "success" },
};

export function InvoiceStatusBadge({
  status,
  invoice,
}: {
  status: InvoiceStatus;
  invoice?: Invoice | null;
}) {
  const isMissingInfo =
    !invoice ||
    invoice.has_total_mismatch ||
    invoice.is_non_invoice ||
    !invoice.vendor_name ||
    !invoice.invoice_number;

  if (isMissingInfo && status !== "failed" && status !== "cancelled") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
        <AlertCircle className="size-3.5" />
        Missing info
      </span>
    );
  }

  // For exported invoices, distinguish between Excel export and download
  let resolvedStatus: string = status;
  if (status === "exported") {
    resolvedStatus = invoice?.exported_at ? "exported_excel" : "exported_download";
  }

  const config = statusConfig[resolvedStatus] ?? statusConfig.uploaded;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${config.bg} ${config.text}`}
    >
      {config.icon === "success" && <CheckCircle2 className="size-3.5" />}
      {config.icon === "warning" && <AlertCircle className="size-3.5" />}
      {config.label}
    </span>
  );
}
