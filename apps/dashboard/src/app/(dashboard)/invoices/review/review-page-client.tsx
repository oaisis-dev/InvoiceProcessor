"use client";

import { useState, useCallback, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { PdfViewer } from "@/components/viewers/pdf-viewer";
import { ReviewSidebar } from "@/components/invoice/review-sidebar";
import { ReviewFormPanel } from "@/components/invoice/review-form-panel";
import { ReviewBottomBar } from "@/components/invoice/review-bottom-bar";
import {
  ConfigureFieldsSheet,
  extractUnboundLabels,
} from "@/components/invoice/configure-fields-sheet";
import {
  createEmptyPendingConfig,
  type PendingConfig,
} from "@/components/invoice/configure-fields-types";
import {
  persistAll,
  PersistError,
  type PersistStep,
} from "@/lib/invoice/persist-all";
import type { Invoice, InvoiceWithLineItems } from "@/types/database";
import type { FieldMappingResponse } from "@/components/invoice/configure-fields-sheet";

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
  // Phase 6: Configure Fields panel open/close.
  const [configureOpen, setConfigureOpen] = useState(false);
  // Phase 7: staged pending config (fields + mappings + scope). Lives on the
  // parent so closing the sheet doesn't drop the user's work; resets when
  // they switch to a different invoice. Phase 9 will flush this to the API
  // on Approve.
  const [pendingConfig, setPendingConfig] = useState<PendingConfig>(() =>
    createEmptyPendingConfig(),
  );

  // Switch the active invoice. Goes through this helper instead of calling
  // setSelectedId directly so the URL stays in sync with the visible row —
  // share/refresh land on the same invoice. Uses history.replaceState
  // rather than router.replace to avoid a server-component re-render
  // (page.tsx re-runs getInvoices + getInvoiceById on every navigation,
  // which is a wasted round-trip when the data is already in local state).
  const selectInvoice = useCallback((id: string | null) => {
    setSelectedId(id);
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (id) {
      url.searchParams.set("id", id);
    } else {
      url.searchParams.delete("id");
    }
    window.history.replaceState(null, "", url.toString());
  }, []);

  const selectedIndex = invoices.findIndex((inv) => inv.id === selectedId);

  // Fetch full invoice data when selection changes.
  // If raw_extraction is missing, the GET handler kicks off background OCR
  // enrichment — poll every 3s until it shows up, then stop.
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
    refetchInterval: (query) => {
      // Stop polling once canonical extraction has landed. Pre-Phase-0b this
      // probed `raw_extraction.extraction / .header` — those shapes no longer
      // exist. `normalized_document.details` is the post-Phase-0b source;
      // presence signals the normalize step completed.
      const inv = query.state.data as InvoiceWithLineItems | null | undefined;
      if (!inv) return false;
      const normalized = inv.normalized_document as
        | Record<string, unknown>
        | null
        | undefined;
      const hasExtraction =
        normalized &&
        typeof normalized.details === "object" &&
        normalized.details !== null;
      return hasExtraction ? false : 3000;
    },
  });

  // Fetch field-mapping alongside the invoice so the form can render
  // sections dynamically from `org_sections` + canonical fields. TanStack
  // dedupes with the ConfigureFieldsSheet's own fetch (same queryKey).
  const { data: fieldMapping } = useQuery<FieldMappingResponse>({
    queryKey: ["field-mapping", selectedId],
    queryFn: async () => {
      if (!selectedId) throw new Error("No invoice selected");
      const res = await fetch(`/api/invoices/${selectedId}/field-mapping`);
      if (!res.ok) throw new Error("Failed to load field mapping");
      return res.json();
    },
    enabled: !!selectedId,
    staleTime: 30_000,
  });

  // Track metadata + line item edits locally
  const [editedMetadata, setEditedMetadata] = useState<Record<string, unknown>>({});
  const [editedLineItems, setEditedLineItems] = useState<Record<string, unknown>[] | null>(null);

  // Merge local edits into the invoice so the form is a controlled component.
  // Priority: editedMetadata > top-level DB fields > OCR extraction (handled in form).
  const mergedInvoice = useMemo(() => {
    if (!activeInvoice) return null;
    return {
      ...activeInvoice,
      ...editedMetadata,
      ...(editedLineItems !== null
        ? { line_items: editedLineItems as unknown as InvoiceWithLineItems["line_items"] }
        : {}),
    } as InvoiceWithLineItems;
  }, [activeInvoice, editedMetadata, editedLineItems]);

  // Reset edits when switching invoices
  useEffect(() => {
    setEditedMetadata({});
    setEditedLineItems(null);
    setIsDirty(false);
    setPendingConfig(createEmptyPendingConfig());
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
        const existing = updated[index] ?? { id: `new-${Date.now()}-${index}`, sort_order: index };
        // `extra.<key>` paths route into the JSONB extras dict for the row.
        // Used by pending line-item canonical columns whose values live in
        // `invoice_line_items.extra` rather than as a top-level column.
        if (field.startsWith("extra.")) {
          const extraKey = field.slice("extra.".length);
          const currentExtra =
            ((existing as Record<string, unknown>).extra ?? {}) as Record<
              string,
              unknown
            >;
          updated[index] = {
            ...existing,
            extra: { ...currentExtra, [extraKey]: value },
          };
        } else {
          updated[index] = { ...existing, [field]: value };
        }
        return updated;
      });
      setIsDirty(true);
    },
    [activeInvoice],
  );

  // Phase 9 — unified persist. Replaces the old saveMutation + approveMutation.
  //
  //   approve: false → Save draft (POST /fields + /mappings if scope=org, PUT invoice, no /approve)
  //   approve: true  → Confirm Invoice (same sequence then POST /approve)
  //
  // The orchestrator (lib/invoice/persist-all.ts) populates realId slots on
  // each pending item as it goes. On partial failure we replace pendingConfig
  // with the returned (partially-realId-populated) snapshot so a retry skips
  // anything that already landed — keeps Approve-retry safe from duplicate
  // field/mapping POSTs.
  const persistAllMutation = useMutation({
    mutationFn: async (vars: { approve: boolean }) => {
      if (!selectedId) throw new Error("No invoice selected");
      return persistAll({
        invoiceId: selectedId,
        pendingConfig,
        editedMetadata,
        editedLineItems,
        approve: vars.approve,
      });
    },
    onSuccess: (result, vars) => {
      // Clear local edits — they're persisted now.
      setEditedMetadata({});
      setEditedLineItems(null);
      setIsDirty(false);
      // Drop pendingConfig entirely on success — the canonical state has
      // advanced past staging. A fresh sheet open will refetch from the org.
      setPendingConfig(createEmptyPendingConfig());

      if (vars.approve) {
        toast.success("Invoice approved");
        // Mark as approved in-memory so the sidebar moves the row from
        // "Ready for review" into the "Approved" bucket without needing
        // a server round-trip. Previously the row was removed from local
        // state entirely, which was the symptom behind "I don't see an
        // Approved section / approved invoices aren't listed".
        setInvoices((prev) =>
          prev.map((inv) =>
            inv.id === selectedId ? { ...inv, status: "approved" } : inv,
          ),
        );
        // Advance selection to the next still-reviewable invoice (skip
        // already-approved rows so we don't park the user on a row that
        // can't accept any of the actions in the bottom bar).
        const REVIEWABLE = new Set(["ready_for_review", "uploaded", "queued", "processing"]);
        const after = invoices.slice(selectedIndex + 1);
        const before = invoices.slice(0, selectedIndex);
        const nextReviewable =
          after.find((inv) => inv.id !== selectedId && REVIEWABLE.has(inv.status)) ??
          before.find((inv) => inv.id !== selectedId && REVIEWABLE.has(inv.status));
        selectInvoice(nextReviewable?.id ?? null);
        queryClient.invalidateQueries({ queryKey: ["invoice-review"] });
        // Newly persisted org canonical fields + mappings only show up in
        // the form (and as line-item columns) once the field-mapping
        // refetches — without this, the column for a just-promoted line-
        // item field disappears until the next page load.
        queryClient.invalidateQueries({ queryKey: ["field-mapping"] });
      } else {
        toast.success("Draft saved");
        queryClient.invalidateQueries({
          queryKey: ["invoice-review", selectedId],
        });
        queryClient.invalidateQueries({
          queryKey: ["field-mapping", selectedId],
        });
      }
    },
    onError: (err, vars) => {
      // Persist realIds for anything that did succeed so retry is idempotent.
      if (err instanceof PersistError) {
        // The orchestrator threw mid-flight; its internal working-config
        // isn't accessible here, so we keep pendingConfig as-is. Any field
        // already POST'd before the throw will 409 on retry and resolve
        // to the same existing_id — equivalent to idempotent realId reuse.
        const stepLabel: Record<PersistStep, string> = {
          sections: "Couldn't create section",
          fields: "Couldn't save field",
          mappings: "Couldn't save mapping",
          invoice: "Couldn't save invoice",
          approve: "Couldn't approve invoice",
        };
        toast.error(
          `${stepLabel[err.step]} — your changes are still here, try again`,
        );
      } else {
        toast.error(
          vars.approve
            ? "Failed to approve — your changes are still here, try again"
            : "Save failed — your changes are still here, try again",
        );
      }
      setIsDirty(true);
    },
  });

  const isDirtyOrPending =
    isDirty ||
    pendingConfig.fields.length > 0 ||
    pendingConfig.sections.length > 0 ||
    pendingConfig.mappings.length > 0;

  const handleSelect = useCallback(
    (id: string) => {
      selectInvoice(id);
    },
    [selectInvoice],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      if (!confirm("Delete this invoice? This cannot be undone.")) return;
      try {
        const res = await fetch(`/api/invoices/${id}`, { method: "DELETE" });
        if (!res.ok) throw new Error("Failed to delete");
        toast.success("Invoice deleted");
        setInvoices((prev) => {
          const next = prev.filter((inv) => inv.id !== id);
          // If we deleted the currently selected invoice, advance to the next one
          if (id === selectedId) {
            const deletedIndex = prev.findIndex((inv) => inv.id === id);
            const fallback = next[Math.min(deletedIndex, next.length - 1)];
            selectInvoice(fallback?.id ?? null);
          }
          return next;
        });
        queryClient.invalidateQueries({ queryKey: ["invoice-review"] });
      } catch {
        toast.error("Failed to delete invoice");
      }
    },
    [selectedId, queryClient, selectInvoice],
  );

  const goNext = useCallback(() => {
    if (selectedIndex < invoices.length - 1) {
      selectInvoice(invoices[selectedIndex + 1]!.id);
    }
  }, [invoices, selectedIndex, selectInvoice]);

  const goPrev = useCallback(() => {
    if (selectedIndex > 0) {
      selectInvoice(invoices[selectedIndex - 1]!.id);
    }
  }, [invoices, selectedIndex, selectInvoice]);

  const canApprove = !!activeInvoice && activeInvoice.status === "ready_for_review";
  const unboundCount = useMemo(
    () => extractUnboundLabels(mergedInvoice).length,
    [mergedInvoice],
  );

  // Keyboard shortcuts: p/n for prev/next, Cmd+S save, Cmd+Enter create bill
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT";

      // Cmd+S — save draft (works even in inputs)
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        if (isDirtyOrPending) persistAllMutation.mutate({ approve: false });
        return;
      }

      // Cmd+Enter — create bill (works even in inputs)
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        if (canApprove) persistAllMutation.mutate({ approve: true });
        return;
      }

      // p/n for prev/next — only when not typing in an input
      if (isInput) return;
      if (e.key === "p" || e.key === "P") { e.preventDefault(); goPrev(); }
      if (e.key === "n" || e.key === "N") { e.preventDefault(); goNext(); }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [goPrev, goNext, isDirtyOrPending, persistAllMutation, canApprove]);

  return (
    <div className="h-[calc(100svh-71px)] -m-4 bg-background md:-m-6 lg:-m-8">
      <ResizablePanelGroup orientation="horizontal" className="h-full w-full">
        <ResizablePanel defaultSize="18%" minSize="14%" maxSize="32%">
          <div className="flex h-full min-w-[240px] flex-col">
            <div className="min-h-0 flex-1 overflow-hidden">
              <ReviewSidebar
                invoices={invoices}
                selectedId={selectedId}
                onSelect={handleSelect}
                onDelete={handleDelete}
              />
            </div>
            <div className="flex h-[49px] shrink-0 items-center justify-between border-t border-[var(--sidebar-border)] px-3 py-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1 text-xs h-7 px-2"
                onClick={goPrev}
                disabled={selectedIndex <= 0}
              >
                <ChevronLeft className="size-3" />
                Prev
                <kbd className="ml-0.5 inline-flex h-4 items-center rounded border border-border/60 bg-muted/50 px-1 font-mono text-[10px] text-muted-foreground">
                  P
                </kbd>
              </Button>
              <span className="text-xs text-muted-foreground tabular-nums">
                {invoices.length > 0 ? `${selectedIndex + 1} of ${invoices.length}` : ""}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="gap-1 text-xs h-7 px-2"
                onClick={goNext}
                disabled={selectedIndex >= invoices.length - 1}
              >
                Next
                <kbd className="ml-0.5 inline-flex h-4 items-center rounded border border-border/60 bg-muted/50 px-1 font-mono text-[10px] text-muted-foreground">
                  N
                </kbd>
                <ChevronRight className="size-3" />
              </Button>
            </div>
          </div>
        </ResizablePanel>

        <ResizableHandle withHandle />

        <ResizablePanel defaultSize="42%" minSize="28%">
          <div className="flex h-full flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto">
              {isLoadingInvoice ? (
                <div className="flex h-full items-center justify-center">
                  <div className="size-6 animate-spin rounded-full border-2 border-foreground/20 border-t-foreground/60" />
                </div>
              ) : mergedInvoice ? (
                <ReviewFormPanel
                  invoice={mergedInvoice}
                  onMetadataChange={handleMetadataChange}
                  onLineItemChange={handleLineItemChange}
                  pendingFields={pendingConfig.fields}
                  onRemovePendingField={(tempId) =>
                    setPendingConfig((p) => ({
                      ...p,
                      fields: p.fields.filter((f) => f.tempId !== tempId),
                    }))
                  }
                  fieldMapping={fieldMapping ?? null}
                />
              ) : (
                <div className="flex h-full items-center justify-center text-muted-foreground text-sm">
                  {invoices.length === 0
                    ? "All invoices have been reviewed"
                    : "Select an invoice to review"}
                </div>
              )}
            </div>
            <div className="shrink-0 border-t border-[var(--sidebar-border)]">
              <ReviewBottomBar
                isDirty={isDirtyOrPending}
                isSaving={persistAllMutation.isPending}
                canApprove={canApprove}
                unboundCount={unboundCount}
                onSave={() => persistAllMutation.mutate({ approve: false })}
                onApprove={() => persistAllMutation.mutate({ approve: true })}
                onConfigureFields={() => setConfigureOpen(true)}
              />
            </div>
          </div>
        </ResizablePanel>

        <ResizableHandle withHandle />

        <ResizablePanel defaultSize="40%" minSize="24%">
          <div className="flex h-full flex-col">
            <div className="min-h-0 flex-1">
              <PdfViewer
                fileUrl={selectedId ? `/api/invoices/${selectedId}/pdf` : null}
                className="h-full"
              />
            </div>
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>

      {/* Phase 6 shell + Phase 7 editor. */}
      <ConfigureFieldsSheet
        invoice={mergedInvoice}
        invoiceId={selectedId}
        open={configureOpen}
        onOpenChange={setConfigureOpen}
        pending={pendingConfig}
        onPendingChange={setPendingConfig}
      />
    </div>
  );
}
