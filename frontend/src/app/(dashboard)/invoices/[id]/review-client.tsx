"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, Save, TriangleAlert } from "lucide-react";
import { PdfViewer } from "@/components/pdf-viewer";
import {
  EDITABLE_METADATA_FIELDS,
  type EditableInvoiceMetadataField,
  type InvoiceMetadataValues,
  InvoiceMetadataForm,
} from "@/components/invoice-metadata-form";
import { LineItemsTable } from "@/components/line-items-table";
import { InvoiceActionsBar } from "@/components/invoice-actions-bar";
import { EmailContextBanner } from "@/components/email-context-banner";
import { DuplicateWarningBanner } from "@/components/duplicate-warning-banner";
import { TotalMismatchBanner } from "@/components/total-mismatch-banner";
import { Button } from "@/components/ui/button";
import { updateInvoice } from "@/lib/api-client";
import type {
  Invoice,
  InvoiceLineItem,
  InvoiceWithLineItems,
} from "@/types/database";

interface InvoiceReviewClientProps {
  invoice: InvoiceWithLineItems;
  pdfUrl: string | null;
}

type SaveLifecycle = "idle" | "dirty" | "saving" | "saved" | "error";

function pickMetadata(invoice: Invoice): InvoiceMetadataValues {
  return {
    vendor_name: invoice.vendor_name,
    invoice_number: invoice.invoice_number,
    invoice_date: invoice.invoice_date,
    total_amount: invoice.total_amount,
  };
}

function areMetadataValuesEqual(
  a: InvoiceMetadataValues,
  b: InvoiceMetadataValues
): boolean {
  return (
    (a.vendor_name ?? null) === (b.vendor_name ?? null)
    && (a.invoice_number ?? null) === (b.invoice_number ?? null)
    && (a.invoice_date ?? null) === (b.invoice_date ?? null)
    && (a.total_amount ?? null) === (b.total_amount ?? null)
  );
}

function normalizeLineItem(item: InvoiceLineItem) {
  return {
    sort_order: item.sort_order,
    quantity: item.quantity ?? null,
    size: item.size ?? null,
    unit: item.unit ?? null,
    description: item.description ?? null,
    item_code: item.item_code ?? null,
    unit_price: item.unit_price ?? null,
    extended_price: item.extended_price ?? null,
    category: item.category ?? null,
    account: item.account ?? null,
    sub_account: item.sub_account ?? null,
    extra: item.extra ?? {},
  };
}

function areLineItemsEqual(a: InvoiceLineItem[], b: InvoiceLineItem[]): boolean {
  if (a.length !== b.length) return false;

  for (let index = 0; index < a.length; index++) {
    const left = a[index];
    const right = b[index];
    if (!left || !right) return false;

    if (JSON.stringify(normalizeLineItem(left)) !== JSON.stringify(normalizeLineItem(right))) {
      return false;
    }
  }

  return true;
}

function buildLineItemPayload(items: InvoiceLineItem[]): Partial<InvoiceLineItem>[] {
  return items.map((item) => ({
    quantity: item.quantity ?? null,
    size: item.size ?? null,
    unit: item.unit ?? null,
    description: item.description ?? null,
    item_code: item.item_code ?? null,
    unit_price: item.unit_price ?? null,
    extended_price: item.extended_price ?? null,
    category: item.category ?? null,
    account: item.account ?? null,
    sub_account: item.sub_account ?? null,
    extra: item.extra ?? {},
  }));
}

export function InvoiceReviewClient({
  invoice: initialInvoice,
  pdfUrl,
}: InvoiceReviewClientProps) {
  const router = useRouter();

  const [invoiceState, setInvoiceState] = useState<InvoiceWithLineItems>(initialInvoice);
  const [baselineMetadata, setBaselineMetadata] = useState<InvoiceMetadataValues>(
    () => pickMetadata(initialInvoice)
  );
  const [draftMetadata, setDraftMetadata] = useState<InvoiceMetadataValues>(
    () => pickMetadata(initialInvoice)
  );
  const [baselineLineItems, setBaselineLineItems] = useState<InvoiceLineItem[]>(
    () => initialInvoice.line_items
  );
  const [draftLineItems, setDraftLineItems] = useState<InvoiceLineItem[]>(
    () => initialInvoice.line_items
  );
  const [saveState, setSaveState] = useState<SaveLifecycle>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const savedStateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (
    invoiceState.id !== initialInvoice.id
    || invoiceState.updated_at !== initialInvoice.updated_at
  ) {
    setInvoiceState(initialInvoice);
    setBaselineMetadata(pickMetadata(initialInvoice));
    setDraftMetadata(pickMetadata(initialInvoice));
    setBaselineLineItems(initialInvoice.line_items);
    setDraftLineItems(initialInvoice.line_items);
    setSaveState("idle");
    setSaveError(null);
  }

  useEffect(() => {
    if (savedStateTimerRef.current) {
      clearTimeout(savedStateTimerRef.current);
      savedStateTimerRef.current = null;
    }
  }, [initialInvoice.id, initialInvoice.updated_at]);

  useEffect(() => {
    return () => {
      if (savedStateTimerRef.current) {
        clearTimeout(savedStateTimerRef.current);
      }
    };
  }, []);

  const metadataDirtyFields = useMemo(() => {
    const dirty = new Set<EditableInvoiceMetadataField>();

    for (const field of EDITABLE_METADATA_FIELDS) {
      if ((baselineMetadata[field.key] ?? null) !== (draftMetadata[field.key] ?? null)) {
        dirty.add(field.key);
      }
    }

    return dirty;
  }, [baselineMetadata, draftMetadata]);

  const lineItemDirtyRowIds = useMemo(() => {
    const dirty = new Set<string>();

    for (let index = 0; index < draftLineItems.length; index++) {
      const current = draftLineItems[index];
      const baseline = baselineLineItems[index];
      if (!current || !baseline) {
        if (current) dirty.add(current.id);
        continue;
      }

      if (JSON.stringify(normalizeLineItem(current)) !== JSON.stringify(normalizeLineItem(baseline))) {
        dirty.add(current.id);
      }
    }

    return dirty;
  }, [baselineLineItems, draftLineItems]);

  const deletedRowCount = useMemo(() => {
    if (baselineLineItems.length <= draftLineItems.length) return 0;
    return baselineLineItems.length - draftLineItems.length;
  }, [baselineLineItems.length, draftLineItems.length]);

  const isDirty = useMemo(() => {
    return (
      !areMetadataValuesEqual(baselineMetadata, draftMetadata)
      || !areLineItemsEqual(baselineLineItems, draftLineItems)
    );
  }, [baselineLineItems, baselineMetadata, draftLineItems, draftMetadata]);

  const resolvedSaveState: SaveLifecycle =
    !isDirty && saveState === "dirty" ? "idle" : saveState;

  const workingInvoice = useMemo<InvoiceWithLineItems>(
    () => ({
      ...invoiceState,
      ...draftMetadata,
      line_items: draftLineItems,
    }),
    [draftLineItems, draftMetadata, invoiceState]
  );

  const handleMetadataChange = useCallback(
    (field: EditableInvoiceMetadataField, value: string) => {
      setSaveError(null);
      setSaveState("dirty");
      setDraftMetadata((prev) => {
        if (field === "total_amount") {
          return {
            ...prev,
            total_amount: value ? parseFloat(value) : null,
          };
        }

        if (field === "invoice_date") {
          return {
            ...prev,
            invoice_date: value || null,
          };
        }

        return {
          ...prev,
          [field]: value || null,
        };
      });
    },
    []
  );

  const handleLineItemsUpdate = useCallback((items: InvoiceLineItem[]) => {
    setSaveError(null);
    setSaveState("dirty");
    setDraftLineItems(items);
  }, []);

  const handleSaveChanges = useCallback(async () => {
    if (!isDirty || saveState === "saving") return;

    setSaveState("saving");
    setSaveError(null);

    try {
      const payload = {
        ...draftMetadata,
        line_items: buildLineItemPayload(draftLineItems),
      };

      const updated = await updateInvoice(invoiceState.id, payload);

      setInvoiceState((prev) => ({
        ...prev,
        ...updated,
        line_items: draftLineItems,
      }));
      setBaselineMetadata(draftMetadata);
      setBaselineLineItems(draftLineItems);
      setSaveState("saved");

      if (savedStateTimerRef.current) {
        clearTimeout(savedStateTimerRef.current);
      }
      savedStateTimerRef.current = setTimeout(() => {
        setSaveState((current) => (current === "saved" ? "idle" : current));
      }, 2_000);

      router.refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to save invoice changes";
      setSaveError(message);
      setSaveState("error");
    }
  }, [
    draftLineItems,
    draftMetadata,
    invoiceState.id,
    isDirty,
    router,
    saveState,
  ]);

  const handleApprove = useCallback(() => {
    setInvoiceState((prev) => ({ ...prev, status: "approved" }));
  }, []);

  const handleExport = useCallback(() => {
    setInvoiceState((prev) => ({ ...prev, status: "exported" }));
  }, []);

  const handleReject = useCallback(() => {
    setInvoiceState((prev) => ({ ...prev, status: "cancelled" }));
    router.push("/invoices");
  }, [router]);

  const handleRetry = useCallback(() => {
    setInvoiceState((prev) => ({
      ...prev,
      status: "queued",
      error_message: null,
      progress: 0,
    }));
  }, []);

  const handleDuplicateResolved = useCallback(
    (action: "dismiss" | "confirm_duplicate") => {
      if (action === "confirm_duplicate") {
        setInvoiceState((prev) => ({
          ...prev,
          status: "cancelled",
          duplicate_status: "confirmed_duplicate",
        }));
      } else {
        setInvoiceState((prev) => ({
          ...prev,
          duplicate_status: "dismissed",
        }));
      }
    },
    []
  );

  const handleDuplicateCheck = useCallback(() => {}, []);

  const totalMismatch = useMemo(() => {
    if (draftMetadata.total_amount == null) return null;

    const prices = draftLineItems
      .map((item) => item.extended_price)
      .filter((price): price is number => price != null);

    if (prices.length === 0) return null;

    const computed = Math.round(prices.reduce((sum, price) => sum + price, 0) * 100) / 100;
    const expected = Math.round(draftMetadata.total_amount * 100) / 100;

    if (expected === computed) return null;

    return { expectedTotal: expected, computedTotal: computed };
  }, [draftLineItems, draftMetadata.total_amount]);

  const unsavedSummary = useMemo(() => {
    const parts: string[] = [];

    if (metadataDirtyFields.size > 0) {
      parts.push(`${metadataDirtyFields.size} metadata change${metadataDirtyFields.size === 1 ? "" : "s"}`);
    }
    if (lineItemDirtyRowIds.size > 0) {
      parts.push(`${lineItemDirtyRowIds.size} edited row${lineItemDirtyRowIds.size === 1 ? "" : "s"}`);
    }
    if (deletedRowCount > 0) {
      parts.push(`${deletedRowCount} deleted row${deletedRowCount === 1 ? "" : "s"}`);
    }

    return parts.join(" • ");
  }, [deletedRowCount, lineItemDirtyRowIds.size, metadataDirtyFields.size]);

  return (
    <>
      <div className="flex justify-end">
        <InvoiceActionsBar
          invoice={workingInvoice}
          onApprove={handleApprove}
          onExport={handleExport}
          onReject={handleReject}
          onRetry={handleRetry}
          onCheckDuplicate={handleDuplicateCheck}
        />
      </div>

      <div className="flex flex-col gap-2 rounded-xl border border-border/60 bg-muted/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-sm">
          {resolvedSaveState === "dirty" && (
            <>
              <TriangleAlert className="size-4 text-amber-600" />
              <span className="font-medium text-amber-700">Unsaved changes</span>
              {unsavedSummary && <span className="text-muted-foreground">{unsavedSummary}</span>}
            </>
          )}

          {resolvedSaveState === "saving" && (
            <>
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
              <span className="text-muted-foreground">Saving invoice updates...</span>
            </>
          )}

          {resolvedSaveState === "saved" && (
            <>
              <CheckCircle2 className="size-4 text-emerald-600" />
              <span className="font-medium text-emerald-700">All changes saved</span>
            </>
          )}

          {resolvedSaveState === "error" && (
            <>
              <TriangleAlert className="size-4 text-red-600" />
              <span className="font-medium text-red-700">
                {saveError ?? "Unable to save changes."}
              </span>
            </>
          )}

          {resolvedSaveState === "idle" && (
            <span className="text-muted-foreground">No unsaved changes</span>
          )}
        </div>

        <Button
          onClick={handleSaveChanges}
          disabled={!isDirty || resolvedSaveState === "saving"}
          data-testid="save-review-button"
        >
          {resolvedSaveState === "saving" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Save className="size-4" />
          )}
          {resolvedSaveState === "saving" ? "Saving..." : "Save Changes"}
        </Button>
      </div>

      {workingInvoice.duplicate_status === "suspected" && workingInvoice.duplicate_group && (
        <DuplicateWarningBanner
          invoiceId={workingInvoice.id}
          duplicateStatus={workingInvoice.duplicate_status}
          duplicateGroup={workingInvoice.duplicate_group}
          onResolved={handleDuplicateResolved}
        />
      )}

      {workingInvoice.source === "email" && workingInvoice.email_context && (
        <EmailContextBanner
          fromEmail={workingInvoice.email_context.from_email}
          subject={workingInvoice.email_context.subject}
          receivedAt={workingInvoice.email_context.received_at}
        />
      )}

      {totalMismatch && (
        <TotalMismatchBanner
          expectedTotal={totalMismatch.expectedTotal}
          computedTotal={totalMismatch.computedTotal}
        />
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="lg:sticky lg:top-6 lg:self-start">
          <PdfViewer fileUrl={pdfUrl} />
        </div>

        <div className="flex flex-col gap-6">
          <InvoiceMetadataForm
            invoice={workingInvoice}
            values={draftMetadata}
            dirtyFields={metadataDirtyFields}
            onFieldChange={handleMetadataChange}
          />
          <LineItemsTable
            invoiceId={workingInvoice.id}
            lineItems={draftLineItems}
            dirtyRowIds={lineItemDirtyRowIds}
            onUpdate={handleLineItemsUpdate}
          />
        </div>
      </div>
    </>
  );
}
