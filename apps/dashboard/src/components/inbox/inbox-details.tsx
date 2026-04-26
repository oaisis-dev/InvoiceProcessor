"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Trash2,
  MoreVertical,
  Check,
  RefreshCw,
  Pencil,
  Download,
  Copy,
  Ban,
  Mail,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { toast } from "@/lib/toast";
import { PdfViewer } from "@/components/viewers/pdf-viewer";
import { formatCurrency } from "@/lib/format";
import type { InboxInvoiceItem } from "./inbox-item";

interface InboxDetailsProps {
  itemId?: string;
  onClose: () => void;
  onDeleted: () => void;
}

function parseVendorName(item: InboxInvoiceItem): string {
  // Use invoice vendor name if available (linked invoice record)
  if (item.invoice?.vendor_name) return item.invoice.vendor_name;
  // Use OCR-extracted vendor name from attachment classification
  if (item.vendor_name) return item.vendor_name;
  // Use OCR-extracted display_name from ingestion
  const ingestion = item.ingestion;
  if (ingestion?.display_name) return ingestion.display_name;
  // Parse from filename
  const filename = item.filename ?? "";
  const fnMatch = filename.match(/^invoice_(.+?)_\d+\.pdf$/i);
  if (fnMatch?.[1]) return fnMatch[1];
  // Parse from from_email
  const name = ingestion?.from_email || filename || "Unknown";
  const match = name.match(/^(.+?)\s*<[^>]+>$/);
  if (match?.[1]) return match[1].trim();
  if (name.includes("@")) return name.split("@")[0] ?? name;
  return name;
}

function toNumber(value: unknown): number | null {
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

function getInvoiceSummaryAmount(item: InboxInvoiceItem): number | null {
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

function formatDetailDate(dateStr: string): string {
  const date = new Date(dateStr);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const year = date.getFullYear();
  return `${month}/${day}/${year}`;
}

function GmailIcon({ className }: { className?: string }) {
  return (
    <svg className={className} xmlns="http://www.w3.org/2000/svg" width={24} height={24} viewBox="0 0 48 48">
      <path fill="#4caf50" d="m45 16.2-5 2.75-5 4.75V40h7a3 3 0 0 0 3-3V16.2z" />
      <path fill="#1e88e5" d="m3 16.2 3.614 1.71L13 23.7V40H6a3 3 0 0 1-3-3V16.2z" />
      <path fill="#e53935" d="m35 11.2-11 8.25-11-8.25-1 5.8 1 6.7 11 8.25 11-8.25 1-6.7z" />
      <path fill="#c62828" d="M3 12.298V16.2l10 7.5V11.2L9.876 8.859A4.298 4.298 0 0 0 3 12.298z" />
      <path fill="#fbc02d" d="M45 12.298V16.2l-10 7.5V11.2l3.124-2.341A4.298 4.298 0 0 1 45 12.298z" />
    </svg>
  );
}

function SourceIcon({ source }: { source: string | undefined }) {
  if (source === "google" || !source || source === "email") {
    return <GmailIcon className="size-6" />;
  }
  if (source === "microsoft") {
    return <Mail className="size-5 text-blue-500" />;
  }
  return <Mail className="size-5 text-muted-foreground" />;
}

export function InboxDetails({ itemId, onClose, onDeleted }: InboxDetailsProps) {
  const queryClient = useQueryClient();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  // itemId is now an attachment ID — fetch the attachment + parent ingestion
  const { data: item, isLoading } = useQuery({
    queryKey: ["inbox-attachment", itemId],
    queryFn: async () => {
      // Fetch the attachment with its parent ingestion
      const res = await fetch(`/api/inbox/${itemId}?type=attachment`);
      if (!res.ok) throw new Error("Failed to fetch item");
      return res.json();
    },
    enabled: !!itemId,
  });

  const ingestionId = item?.ingestion?.id ?? item?.email_ingestion_id;

  const updateMutation = useMutation({
    mutationFn: async (updates: Record<string, unknown>) => {
      if (!ingestionId) throw new Error("No ingestion ID");
      const res = await fetch(`/api/inbox/${ingestionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error("Failed to update");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inbox-attachment", itemId] });
      queryClient.invalidateQueries({ queryKey: ["inbox-invoices"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!ingestionId) throw new Error("No ingestion ID");
      const res = await fetch(`/api/inbox/${ingestionId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete");
    },
    onSuccess: () => {
      toast.success("Item deleted");
      queryClient.invalidateQueries({ queryKey: ["inbox-invoices"] });
      onDeleted();
    },
  });

  if (!itemId) {
    return (
      <div className="hidden md:flex h-full w-[614px] shrink-0 flex-col border border-border bg-background items-center justify-center">
        <p className="text-sm text-muted-foreground/50">Select an item to preview</p>
      </div>
    );
  }

  if (isLoading || !item) {
    return (
      <div className="hidden md:flex h-full w-[614px] shrink-0 items-center justify-center border border-border bg-background">
        <div className="size-6 animate-spin rounded-full border-2 border-foreground/20 border-t-foreground/60" />
      </div>
    );
  }

  const ingestion = item.ingestion as InboxInvoiceItem["ingestion"];
  const source = (ingestion?.source ?? "email") as string;
  const vendorName = parseVendorName(item as InboxInvoiceItem);
  const summaryAmount =
    getInvoiceSummaryAmount(item) ??
    toNumber(item.amount) ??
    toNumber(ingestion?.amount) ??
    null;
  const summaryCurrency = item.currency ?? ingestion?.currency ?? null;
  const hasPdf = !!item.stored_path;

  return (
    <div className="hidden md:flex h-full w-[614px] shrink-0 flex-col border border-border bg-background overflow-hidden">
      {/* Header toolbar */}
      <div className="flex items-center p-2">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setShowDeleteDialog(true)}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>

        <div className="ml-auto flex items-center">
          <div className="border-r border-border pr-4">
            <SourceIcon source={source} />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon">
                <MoreVertical className="size-4" />
                <span className="sr-only">More</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem
                onClick={() => {
                  updateMutation.mutate({
                    status: ingestion?.status === "completed" ? "pending" : "completed",
                  });
                }}
              >
                {ingestion?.status === "completed" ? (
                  <>
                    <Ban className="size-4" />
                    Mark pending
                  </>
                ) : (
                  <>
                    <Check className="size-4" />
                    Mark as done
                  </>
                )}
              </DropdownMenuItem>

              <DropdownMenuItem>
                <RefreshCw className="size-4" />
                Retry Matching
              </DropdownMenuItem>

              <DropdownMenuItem>
                <Pencil className="size-4" />
                Edit
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={async () => {
                  try {
                    const res = await fetch(`/api/inbox/attachments/${itemId}`);
                    if (!res.ok) throw new Error("Download failed");
                    const blob = await res.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = item.filename ?? "invoice.pdf";
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                  } catch {
                    toast.error("Failed to download file");
                  }
                }}
              >
                <Download className="size-4" />
                Download
              </DropdownMenuItem>

              <DropdownMenuItem>
                <Copy className="size-4" />
                Copy Link
              </DropdownMenuItem>

              {ingestion?.from_email && ingestion?.from_email !== "upload" && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Ban className="size-4" />
                    Blocklist
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuItem
                      onClick={async () => {
                        const res = await fetch("/api/settings/email-accounts/blocklist", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ type: "email", value: ingestion?.from_email }),
                        });
                        if (res.ok) toast.success(`Blocked: ${ingestion?.from_email}`);
                      }}
                    >
                      Block email
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={async () => {
                        const fromEmail = ingestion?.from_email;
                        if (!fromEmail) return;
                        const domain = fromEmail.split("@")[1];
                        if (!domain) return;
                        const res = await fetch("/api/settings/email-accounts/blocklist", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ type: "domain", value: domain }),
                        });
                        if (res.ok) toast.success(`Blocked domain: ${domain}`);
                      }}
                    >
                      Block domain
                    </DropdownMenuItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}

              <DropdownMenuItem
                onClick={() => setShowDeleteDialog(true)}
                className="text-destructive focus:text-destructive"
              >
                <Trash2 className="size-4" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <Separator />

      {/* Invoice summary strip */}
      <div className="flex items-start p-4">
        <div className="flex items-start gap-3 text-sm">
          <div className="flex size-10 items-center justify-center rounded-full bg-muted text-sm font-medium text-muted-foreground shrink-0">
            {vendorName?.charAt(0)?.toUpperCase() ?? "?"}
          </div>
          <div className="grid gap-1">
            <div className="font-semibold text-foreground">{vendorName}</div>
            <div className="text-xs text-muted-foreground">
              {summaryAmount != null ? formatCurrency(summaryAmount, summaryCurrency) : "$0.00"}
            </div>
          </div>
        </div>
        <div className="ml-auto text-xs text-muted-foreground">
          {formatDetailDate(ingestion?.created_at ?? item.created_at)}
        </div>
      </div>

      <Separator />

      {/* Document preview area */}
      <div className="flex-1 overflow-y-auto scrollbar-hide min-h-0">
        {hasPdf ? (
          <div className="h-full">
            <PdfViewer
              key={itemId}
              fileUrl={`/api/inbox/attachments/${itemId}`}
              className="h-full"
            />
          </div>
        ) : (
          <div className="flex h-full items-center justify-center">
            <div className="text-center">
              <p className="text-sm text-muted-foreground">
                {item.filename ?? "Attachment"}
              </p>
              <p className="text-xs text-muted-foreground/50 mt-1">Preview not available</p>
            </div>
          </div>
        )}
      </div>

      {/* Delete confirmation */}
      <AlertDialog.Root open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
          <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-popover p-6 shadow-xl">
            <AlertDialog.Title className="text-base font-semibold text-foreground">
              Delete inbox item?
            </AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm text-muted-foreground">
              This will permanently delete this item and its attachments.
            </AlertDialog.Description>
            <div className="mt-4 flex justify-end gap-2">
              <AlertDialog.Cancel asChild>
                <button
                  type="button"
                  className="rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  Cancel
                </button>
              </AlertDialog.Cancel>
              <AlertDialog.Action asChild>
                <button
                  type="button"
                  onClick={() => deleteMutation.mutate()}
                  className="rounded-md bg-destructive px-3 py-1.5 text-sm text-destructive-foreground hover:bg-destructive/90"
                >
                  Delete
                </button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  );
}
