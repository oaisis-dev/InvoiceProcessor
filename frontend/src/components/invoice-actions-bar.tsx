"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle, Download, XCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { approveInvoice, exportInvoice } from "@/lib/api-client";
import type { Invoice, InvoiceStatus } from "@/types/database";

interface InvoiceActionsBarProps {
  invoice: Invoice;
  onApprove: () => void;
  onExport: () => void;
  onReject: () => void;
}

/**
 * Statuses where the approve action is available.
 */
const APPROVABLE_STATUSES: InvoiceStatus[] = [
  "ready_for_review",
  "processing",
  "uploaded",
  "queued",
];

/**
 * Statuses where the export action is available.
 */
const EXPORTABLE_STATUSES: InvoiceStatus[] = [
  "approved",
  "exported",
];

export function InvoiceActionsBar({
  invoice,
  onApprove,
  onExport,
  onReject,
}: InvoiceActionsBarProps) {
  const router = useRouter();
  const [isApproving, setIsApproving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);
  const [showRejectConfirm, setShowRejectConfirm] = useState(false);

  const canApprove = APPROVABLE_STATUSES.includes(invoice.status);
  const canExport = EXPORTABLE_STATUSES.includes(invoice.status);
  const isCancelled = invoice.status === "cancelled";

  const handleApprove = useCallback(async () => {
    setIsApproving(true);
    try {
      await approveInvoice(invoice.id);
      toast.success("Invoice approved successfully");
      onApprove();
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to approve invoice";
      toast.error(message);
    } finally {
      setIsApproving(false);
    }
  }, [invoice.id, onApprove, router]);

  const handleExport = useCallback(async () => {
    setIsExporting(true);
    try {
      const blob = await exportInvoice(invoice.id);
      // Trigger browser download
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `invoice-${invoice.invoice_number ?? invoice.id}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success("Invoice exported successfully");
      onExport();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to export invoice";
      toast.error(message);
    } finally {
      setIsExporting(false);
    }
  }, [invoice.id, invoice.invoice_number, onExport]);

  const handleRejectConfirm = useCallback(async () => {
    setIsRejecting(true);
    try {
      // Use the update endpoint to set status to cancelled
      const { updateInvoice } = await import("@/lib/api-client");
      await updateInvoice(invoice.id, {
        status: "cancelled",
      } as Partial<Invoice>);
      toast.success("Invoice rejected");
      onReject();
      setShowRejectConfirm(false);
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to reject invoice";
      toast.error(message);
    } finally {
      setIsRejecting(false);
    }
  }, [invoice.id, onReject, router]);

  return (
    <div className="flex items-center gap-2">
      {/* Approve */}
      <Button
        size="sm"
        onClick={handleApprove}
        disabled={!canApprove || isApproving || isCancelled}
        className="bg-emerald-600 text-white hover:bg-emerald-700"
      >
        {isApproving ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <CheckCircle className="size-4" />
        )}
        {isApproving ? "Approving..." : "Approve"}
      </Button>

      {/* Export */}
      <Button
        variant="outline"
        size="sm"
        onClick={handleExport}
        disabled={!canExport || isExporting}
      >
        {isExporting ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <Download className="size-4" />
        )}
        {isExporting ? "Exporting..." : "Download"}
      </Button>

      {/* Reject with confirmation */}
      {!showRejectConfirm ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowRejectConfirm(true)}
          disabled={isCancelled || invoice.status === "approved"}
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          <XCircle className="size-4" />
          Reject
        </Button>
      ) : (
        <div className="flex items-center gap-1.5 rounded-md border border-destructive/20 bg-destructive/5 px-2 py-1">
          <span className="text-xs text-destructive">Reject this invoice?</span>
          <Button
            variant="destructive"
            size="xs"
            onClick={handleRejectConfirm}
            disabled={isRejecting}
          >
            {isRejecting ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              "Yes"
            )}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => setShowRejectConfirm(false)}
          >
            No
          </Button>
        </div>
      )}
    </div>
  );
}
