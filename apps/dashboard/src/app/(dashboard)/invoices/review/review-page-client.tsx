"use client";

import { useState, useCallback, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Separator } from "@/components/ui/separator";
import { PdfViewer } from "@/components/viewers/pdf-viewer";
import { ReviewSidebar } from "@/components/invoice/review-sidebar";
import { ReviewFormPanel } from "@/components/invoice/review-form-panel";
import { ReviewBottomBar } from "@/components/invoice/review-bottom-bar";
import type { Invoice, InvoiceWithLineItems } from "@/types/database";

interface ReviewPageClientProps {
  initialInvoices: Invoice[];
  initialInvoice: InvoiceWithLineItems | null;
  initialSelectedId: string | null;
}

export function ReviewPageClient({
  initialInvoices,
  initialInvoice,
  initialSelectedId,
}: ReviewPageClientProps) {
  const queryClient = useQueryClient();
  const [invoices, setInvoices] = useState(initialInvoices);
  const [selectedId, setSelectedId] = useState(initialSelectedId);
  const [isDirty, setIsDirty] = useState(false);

  const selectedIndex = invoices.findIndex((inv) => inv.id === selectedId);

  // Fetch full invoice data when selection changes
  const { data: activeInvoice, isLoading: isLoadingInvoice } = useQuery({
    queryKey: ["invoice-review", selectedId],
    queryFn: async () => {
      if (!selectedId) return null;
      const res = await fetch(`/api/invoices/${selectedId}`);
      if (!res.ok) throw new Error("Failed to fetch invoice");
      return res.json() as Promise<InvoiceWithLineItems>;
    },
    enabled: !!selectedId,
    initialData: selectedId === initialSelectedId ? initialInvoice : undefined,
    staleTime: 30_000,
  });

  // Track metadata + line item edits locally
  const [editedMetadata, setEditedMetadata] = useState<Record<string, unknown>>({});
  const [editedLineItems, setEditedLineItems] = useState<Record<string, unknown>[] | null>(null);

  // Reset edits when switching invoices
  useEffect(() => {
    setEditedMetadata({});
    setEditedLineItems(null);
    setIsDirty(false);
  }, [selectedId]);

  const handleMetadataChange = useCallback((field: string, value: unknown) => {
    setEditedMetadata((prev) => ({ ...prev, [field]: value }));
    setIsDirty(true);
  }, []);

  const handleLineItemChange = useCallback(
    (index: number, field: string, value: unknown) => {
      setEditedLineItems((prev) => {
        const items = prev ?? (activeInvoice?.line_items as unknown as Record<string, unknown>[]) ?? [];
        const updated = [...items];
        updated[index] = { ...updated[index], [field]: value };
        return updated;
      });
      setIsDirty(true);
    },
    [activeInvoice],
  );

  // Save mutation
  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!selectedId || !activeInvoice) return;
      const res = await fetch(`/api/invoices/${selectedId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          metadata: { ...activeInvoice.metadata, ...editedMetadata },
          ...(editedMetadata.vendor_name !== undefined && { vendor_name: editedMetadata.vendor_name }),
          ...(editedMetadata.invoice_number !== undefined && { invoice_number: editedMetadata.invoice_number }),
          ...(editedMetadata.invoice_date !== undefined && { invoice_date: editedMetadata.invoice_date }),
          ...(editedMetadata.total_amount !== undefined && { total_amount: editedMetadata.total_amount }),
          ...(editedLineItems && { line_items: editedLineItems }),
        }),
      });
      if (!res.ok) throw new Error("Failed to save");
    },
    onSuccess: () => {
      setIsDirty(false);
      setEditedMetadata({});
      setEditedLineItems(null);
      queryClient.invalidateQueries({ queryKey: ["invoice-review", selectedId] });
      toast.success("Draft saved");
    },
    onError: () => toast.error("Failed to save"),
  });

  // Approve mutation
  const approveMutation = useMutation({
    mutationFn: async () => {
      if (!selectedId) return;
      // Save first if dirty
      if (isDirty) await saveMutation.mutateAsync();
      const res = await fetch(`/api/invoices/${selectedId}/approve`, { method: "POST" });
      if (!res.ok) throw new Error("Failed to approve");
    },
    onSuccess: () => {
      toast.success("Invoice approved");
      // Remove from list and advance to next
      setInvoices((prev) => prev.filter((inv) => inv.id !== selectedId));
      const nextIndex = Math.min(selectedIndex, invoices.length - 2);
      const nextInvoice = invoices.filter((inv) => inv.id !== selectedId)[nextIndex];
      if (nextInvoice) {
        setSelectedId(nextInvoice.id);
      } else {
        setSelectedId(null);
      }
      queryClient.invalidateQueries({ queryKey: ["invoice-review"] });
    },
    onError: () => toast.error("Failed to approve"),
  });

  const handleSelect = useCallback((id: string) => {
    setSelectedId(id);
  }, []);

  const goNext = useCallback(() => {
    if (selectedIndex < invoices.length - 1) {
      setSelectedId(invoices[selectedIndex + 1]!.id);
    }
  }, [invoices, selectedIndex]);

  const goPrev = useCallback(() => {
    if (selectedIndex > 0) {
      setSelectedId(invoices[selectedIndex - 1]!.id);
    }
  }, [invoices, selectedIndex]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "[") { e.preventDefault(); goPrev(); }
      if (e.key === "]") { e.preventDefault(); goNext(); }
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        if (isDirty) saveMutation.mutate();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [goPrev, goNext, isDirty, saveMutation]);

  const canApprove = !!activeInvoice && activeInvoice.status === "ready_for_review";

  return (
    <div className="flex flex-col h-[calc(100vh-64px)] -m-4 md:-m-6 bg-background">
      <div className="flex flex-1 min-h-0">
        {/* Left: Sidebar */}
        <div className="w-[260px] shrink-0 border-r border-border">
          <ReviewSidebar
            invoices={invoices}
            selectedId={selectedId}
            onSelect={handleSelect}
          />
        </div>

        {/* Center: Form */}
        <div className="flex-1 min-w-0 flex flex-col border-r border-border">
          <div className="flex-1 overflow-y-auto">
            {isLoadingInvoice ? (
              <div className="flex h-full items-center justify-center">
                <div className="size-6 animate-spin rounded-full border-2 border-foreground/20 border-t-foreground/60" />
              </div>
            ) : activeInvoice ? (
              <ReviewFormPanel
                invoice={activeInvoice}
                onMetadataChange={handleMetadataChange}
                onLineItemChange={handleLineItemChange}
              />
            ) : (
              <div className="flex h-full items-center justify-center text-muted-foreground text-sm">
                {invoices.length === 0
                  ? "All invoices have been reviewed"
                  : "Select an invoice to review"}
              </div>
            )}
          </div>
        </div>

        {/* Right: PDF Preview */}
        <div className="w-[40%] shrink-0">
          <PdfViewer
            fileUrl={selectedId ? `/api/invoices/${selectedId}/pdf` : null}
            className="h-full"
          />
        </div>
      </div>

      {/* Bottom bar */}
      <ReviewBottomBar
        isDirty={isDirty}
        isSaving={saveMutation.isPending}
        canApprove={canApprove}
        invoiceIndex={selectedIndex}
        totalCount={invoices.length}
        onSave={() => saveMutation.mutate()}
        onApprove={() => approveMutation.mutate()}
        onPrev={goPrev}
        onNext={goNext}
      />
    </div>
  );
}
