"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { updateInvoice } from "@/lib/api/api-client";
import type {
  Invoice,
  InvoiceWithLineItems,
  InvoiceLineItem,
} from "@/types/database";

export function useInvoiceReviewState(
  invoice: InvoiceWithLineItems | null
) {
  // Current working copy of the invoice metadata (excluding line items)
  const [metadata, setMetadata] = useState<Invoice | null>(
    invoice ? { ...invoice } : null
  );
  // Current working copy of line items
  const [lineItems, setLineItems] = useState<InvoiceLineItem[]>(
    invoice?.line_items ?? []
  );

  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Track the invoice id so we can reset when selection changes
  const prevInvoiceIdRef = useRef<string | null>(invoice?.id ?? null);

  // Reset state when a different invoice is selected
  useEffect(() => {
    const newId = invoice?.id ?? null;
    if (newId !== prevInvoiceIdRef.current) {
      prevInvoiceIdRef.current = newId;
      setMetadata(invoice ? { ...invoice } : null);
      setLineItems(invoice?.line_items ?? []);
      setIsDirty(false);
      setIsSaving(false);
    }
  }, [invoice]);

  // Also reset when the same invoice gets refreshed from the server
  // (e.g. after polling updates) and we have no local edits
  useEffect(() => {
    if (!isDirty && invoice) {
      setMetadata({ ...invoice });
      setLineItems(invoice.line_items);
    }
  }, [invoice, isDirty]);

  const handleMetadataChange = useCallback((updates: Partial<Invoice>) => {
    setMetadata((prev) => (prev ? { ...prev, ...updates } : null));
    setIsDirty(true);
  }, []);

  const handleLineItemsChange = useCallback((items: InvoiceLineItem[]) => {
    setLineItems(items);
    setIsDirty(true);
  }, []);

  const handleSave = useCallback(async () => {
    if (!metadata || !isDirty) return;

    setIsSaving(true);
    try {
      const payload: Partial<Invoice> & { line_items: InvoiceLineItem[] } = {
        vendor_name: metadata.vendor_name,
        invoice_number: metadata.invoice_number,
        invoice_date: metadata.invoice_date,
        total_amount: metadata.total_amount,
        metadata: {
          ...(metadata.metadata ?? {}),
          line_items_edited: true,
        },
        line_items: lineItems,
      };

      const updated = await updateInvoice(metadata.id, payload);
      const updatedWithItems = updated as Invoice & {
        line_items?: InvoiceLineItem[];
      };

      // Apply server response back to local state
      setMetadata((prev) =>
        prev ? { ...prev, ...updated } : null
      );
      if (updatedWithItems.line_items) {
        setLineItems(updatedWithItems.line_items);
      }

      setIsDirty(false);
    } finally {
      setIsSaving(false);
    }
  }, [metadata, lineItems, isDirty]);

  return {
    metadata,
    lineItems,
    isDirty,
    isSaving,
    handleMetadataChange,
    handleLineItemsChange,
    handleSave,
  };
}
