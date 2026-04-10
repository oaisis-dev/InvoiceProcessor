"use client";

import { useCallback, useMemo } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { InvoiceWithLineItems, InvoiceLineItem } from "@/types/database";

// ---------------------------------------------------------------------------
// Field configuration
// ---------------------------------------------------------------------------

type FieldType = "text" | "date" | "currency" | "number";

const FIELD_MAP: Record<string, { label: string; type: FieldType }> = {
  vendor_name: { label: "Vendor", type: "text" },
  vendor_address: { label: "Vendor Address", type: "text" },
  vendor_phone: { label: "Phone", type: "text" },
  vendor_email: { label: "Email", type: "text" },
  invoice_number: { label: "Invoice #", type: "text" },
  invoice_date: { label: "Invoice Date", type: "date" },
  due_date: { label: "Due Date", type: "date" },
  payment_terms: { label: "Payment Terms", type: "text" },
  purchase_order_number: { label: "PO Number", type: "text" },
  subtotal: { label: "Subtotal", type: "currency" },
  tax_amount: { label: "Tax", type: "currency" },
  tax_rate: { label: "Tax Rate", type: "number" },
  total_amount: { label: "Total", type: "currency" },
  currency: { label: "Currency", type: "text" },
  customer_name: { label: "Customer", type: "text" },
  customer_address: { label: "Customer Address", type: "text" },
};

type SectionDef = {
  title: string;
  fields: string[];
};

const SECTIONS: SectionDef[] = [
  {
    title: "Vendor",
    fields: ["vendor_name", "vendor_address", "vendor_phone", "vendor_email"],
  },
  {
    title: "Customer",
    fields: ["customer_name", "customer_address"],
  },
  {
    title: "Bill Details",
    fields: [
      "invoice_number",
      "invoice_date",
      "due_date",
      "payment_terms",
      "purchase_order_number",
    ],
  },
  {
    title: "Summary",
    fields: ["subtotal", "tax_amount", "tax_rate", "total_amount", "currency"],
  },
];

// ---------------------------------------------------------------------------
// Line-item columns
// ---------------------------------------------------------------------------

type LineItemColumn = {
  field: string;
  /** OCR response key (line_items[].<ocrKey>) — may differ from DB field */
  ocrKey: string;
  label: string;
  type: "text" | "number" | "currency";
  width: string;
};

const LINE_ITEM_COLUMNS: LineItemColumn[] = [
  { field: "description", ocrKey: "description", label: "Description", type: "text", width: "min-w-[180px]" },
  { field: "quantity", ocrKey: "quantity", label: "Qty", type: "number", width: "w-20" },
  { field: "unit_price", ocrKey: "unit_price", label: "Unit Price", type: "currency", width: "w-24" },
  { field: "extended_price", ocrKey: "total", label: "Total", type: "currency", width: "w-24" },
  { field: "unit", ocrKey: "unit_of_measure", label: "Unit", type: "text", width: "w-20" },
  { field: "category", ocrKey: "category", label: "Category", type: "text", width: "w-28" },
  { field: "item_code", ocrKey: "item_code", label: "Item Code", type: "text", width: "w-24" },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Extract the OCR extraction object from raw_extraction.
 *
 * Handles multiple shapes returned by the OCR service:
 *   1. New format: { extraction: {...}, invoices: [{extraction: {...}}] }
 *   2. Legacy format: { header: {...} }
 *
 * Prefers invoices[0].extraction, falls back to root-level extraction,
 * then to legacy header.
 */
function getOcrExtraction(
  invoice: InvoiceWithLineItems,
): Record<string, unknown> | null {
  const raw = invoice.raw_extraction as Record<string, unknown> | null;
  if (!raw) return null;

  const invoices = raw.invoices as Array<Record<string, unknown>> | undefined;
  const firstInvoiceExtraction =
    invoices?.[0]?.extraction && typeof invoices[0].extraction === "object"
      ? (invoices[0].extraction as Record<string, unknown>)
      : null;
  if (firstInvoiceExtraction) return firstInvoiceExtraction;

  const rootExtraction = raw.extraction as Record<string, unknown> | undefined;
  if (rootExtraction && typeof rootExtraction === "object") return rootExtraction;

  const header = raw.header as Record<string, unknown> | undefined;
  if (header && typeof header === "object") return header;

  return null;
}

/**
 * Resolve a form field value.
 * Priority: top-level present non-null value > OCR extraction > null.
 * User edits are merged into the invoice prop upstream, so typing in a field
 * will show up here via the top-level path (including empty-string clears,
 * which the `editedMetadata` merge preserves as the user's intent).
 */
function resolveValue(
  invoice: InvoiceWithLineItems,
  fieldKey: string,
): unknown {
  const record = invoice as Record<string, unknown>;
  const topLevel = record[fieldKey];
  if (topLevel !== undefined && topLevel !== null) return topLevel;

  const extraction = getOcrExtraction(invoice);
  return extraction?.[fieldKey] ?? null;
}

/**
 * Build the displayed line items list.
 * If persisted line_items exist, use them (with OCR values as fallback per row).
 * Otherwise, synthesize rows from the OCR extraction.line_items array.
 */
function getDisplayLineItems(
  invoice: InvoiceWithLineItems,
): Array<Record<string, unknown> & { id: string; sort_order: number }> {
  if (invoice.line_items && invoice.line_items.length > 0) {
    return invoice.line_items as unknown as Array<
      Record<string, unknown> & { id: string; sort_order: number }
    >;
  }

  const extraction = getOcrExtraction(invoice);
  const ocrItems = extraction?.line_items;
  if (!Array.isArray(ocrItems)) return [];

  return ocrItems.map((item, idx) => {
    const src = (item ?? {}) as Record<string, unknown>;
    return {
      id: `ocr-${idx}`,
      invoice_id: invoice.id,
      sort_order: idx,
      description: src.description ?? null,
      quantity: src.quantity ?? null,
      unit_price: src.unit_price ?? null,
      extended_price: src.total ?? null,
      unit: src.unit_of_measure ?? null,
      category: src.category ?? null,
      item_code: src.item_code ?? null,
    };
  });
}

function formatForInput(value: unknown, type: FieldType): string {
  if (value == null) return "";
  if (type === "date" && typeof value === "string") {
    return value.split("T")[0] ?? "";
  }
  return String(value);
}

function parseInputValue(raw: string, type: FieldType): unknown {
  if (!raw) return null;
  if (type === "currency" || type === "number") {
    const parsed = parseFloat(raw);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return raw;
}

function inputType(type: FieldType): string {
  if (type === "date") return "date";
  if (type === "currency" || type === "number") return "number";
  return "text";
}

function createEmptyLineItem(invoiceId: string, sortOrder: number): InvoiceLineItem {
  return {
    id: `new-${Date.now()}-${sortOrder}`,
    invoice_id: invoiceId,
    sort_order: sortOrder,
    quantity: null,
    size: null,
    unit: null,
    description: null,
    item_code: null,
    unit_price: null,
    extended_price: null,
    tax_amount: null,
    category: null,
    account: null,
    sub_account: null,
    extra: {},
    raw_payload: null,
    normalized_payload: null,
    unresolved_labels: null,
    excluded_labels: null,
    matched_mapping_ids: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Completion badge
// ---------------------------------------------------------------------------

function CompletionBadge({ filled, total }: { filled: number; total: number }) {
  const allDone = filled === total;
  return (
    <span
      className={`ml-auto inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
        allDone
          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
          : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
      }`}
    >
      {filled}/{total} Complete
    </span>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export interface ReviewFormPanelProps {
  invoice: InvoiceWithLineItems;
  onMetadataChange: (field: string, value: unknown) => void;
  onLineItemChange: (index: number, field: string, value: unknown) => void;
  onAddLineItem?: () => void;
  onDeleteLineItem?: (index: number) => void;
}

export function ReviewFormPanel({
  invoice,
  onMetadataChange,
  onLineItemChange,
  onAddLineItem,
  onDeleteLineItem,
}: ReviewFormPanelProps) {
  // ------ Displayed line items (DB rows, or OCR fallback) ------------------
  const displayLineItems = useMemo(
    () => getDisplayLineItems(invoice),
    [invoice],
  );

  // ------ Completion counts per section ------------------------------------

  const sectionCounts = useMemo(() => {
    return SECTIONS.map((section) => {
      let filled = 0;
      for (const key of section.fields) {
        const val = resolveValue(invoice, key);
        if (val != null && val !== "") filled++;
      }
      return { filled, total: section.fields.length };
    });
  }, [invoice]);

  // ------ Metadata field change handler ------------------------------------

  const handleFieldChange = useCallback(
    (fieldKey: string, rawValue: string) => {
      const meta = FIELD_MAP[fieldKey];
      const parsed = parseInputValue(rawValue, meta?.type ?? "text");
      onMetadataChange(fieldKey, parsed);
    },
    [onMetadataChange],
  );

  // ------ Line item handlers -----------------------------------------------

  const handleLineItemFieldChange = useCallback(
    (index: number, field: string, rawValue: string) => {
      const col = LINE_ITEM_COLUMNS.find((c) => c.field === field);
      const type = col?.type ?? "text";
      const parsed = parseInputValue(rawValue, type as FieldType);
      onLineItemChange(index, field, parsed);
    },
    [onLineItemChange],
  );

  const handleAddRow = useCallback(() => {
    if (onAddLineItem) {
      onAddLineItem();
    } else {
      // Fallback: emit a change with a new empty item appended
      const maxSort = invoice.line_items.reduce(
        (max, it) => Math.max(max, it.sort_order),
        0,
      );
      const newItem = createEmptyLineItem(invoice.id, maxSort + 1);
      // Signal the parent by changing the last+1 index with all default fields
      onLineItemChange(invoice.line_items.length, "description", newItem.description);
    }
  }, [invoice, onAddLineItem, onLineItemChange]);

  const handleDeleteRow = useCallback(
    (index: number) => {
      if (onDeleteLineItem) {
        onDeleteLineItem(index);
      }
    },
    [onDeleteLineItem],
  );

  // ------ Render -----------------------------------------------------------

  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-6 p-4">
        {SECTIONS.map((section, sIdx) => {
          const counts = sectionCounts[sIdx]!;
          return (
            <div key={section.title}>
              {sIdx > 0 && <Separator className="mb-6" />}

              {/* Section header */}
              <div className="mb-3 flex items-center">
                <h3 className="text-sm font-semibold text-foreground">
                  {section.title}
                </h3>
                <CompletionBadge filled={counts.filled} total={counts.total} />
              </div>

              {/* Fields */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {section.fields.map((fieldKey) => {
                  const meta = FIELD_MAP[fieldKey]!;
                  const value = resolveValue(invoice, fieldKey);

                  return (
                    <div key={fieldKey} className="flex flex-col gap-1.5">
                      <Label
                        htmlFor={`review-${fieldKey}`}
                        className="text-xs text-muted-foreground"
                      >
                        {meta.label}
                      </Label>
                      <Input
                        id={`review-${fieldKey}`}
                        type={inputType(meta.type)}
                        step={
                          meta.type === "currency"
                            ? "0.01"
                            : meta.type === "number"
                              ? "any"
                              : undefined
                        }
                        value={formatForInput(value, meta.type)}
                        onChange={(e) =>
                          handleFieldChange(fieldKey, e.target.value)
                        }
                        placeholder={meta.label}
                        className="h-8 text-sm"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* ---- Line Items Section ---- */}
        <Separator className="mb-0" />

        <div>
          <div className="mb-3 flex items-center">
            <h3 className="text-sm font-semibold text-foreground">
              Line Items
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                ({displayLineItems.length})
              </span>
            </h3>
            <Button
              variant="outline"
              size="xs"
              className="ml-auto"
              onClick={handleAddRow}
            >
              <Plus className="size-3" />
              Add Row
            </Button>
          </div>

          {displayLineItems.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No line items. Click &quot;Add Row&quot; to add one.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[var(--dashboard-hairline)]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--dashboard-hairline)] bg-[var(--dashboard-panel-muted)]">
                    <th className="px-2 py-1.5 text-left text-xs font-medium text-muted-foreground">
                      #
                    </th>
                    {LINE_ITEM_COLUMNS.map((col) => (
                      <th
                        key={col.field}
                        className={`px-2 py-1.5 text-left text-xs font-medium text-muted-foreground ${col.width}`}
                      >
                        {col.label}
                      </th>
                    ))}
                    {onDeleteLineItem && (
                      <th className="w-8 px-2 py-1.5" />
                    )}
                  </tr>
                </thead>
                <tbody>
                  {displayLineItems.map((item, rowIdx) => (
                    <tr
                      key={item.id as string}
                      className="border-b border-[var(--dashboard-hairline)] last:border-b-0"
                    >
                      <td className="px-2 py-1 text-xs text-muted-foreground">
                        {rowIdx + 1}
                      </td>
                      {LINE_ITEM_COLUMNS.map((col) => {
                        const cellValue = (item as Record<string, unknown>)[col.field];
                        return (
                          <td key={col.field} className={`px-1 py-0.5 ${col.width}`}>
                            <Input
                              type={
                                col.type === "currency" || col.type === "number"
                                  ? "number"
                                  : "text"
                              }
                              step={
                                col.type === "currency"
                                  ? "0.01"
                                  : col.type === "number"
                                    ? "any"
                                    : undefined
                              }
                              value={cellValue != null ? String(cellValue) : ""}
                              onChange={(e) =>
                                handleLineItemFieldChange(
                                  rowIdx,
                                  col.field,
                                  e.target.value,
                                )
                              }
                              placeholder={col.label}
                              className="h-7 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-1"
                            />
                          </td>
                        );
                      })}
                      {onDeleteLineItem && (
                        <td className="px-1 py-0.5">
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => handleDeleteRow(rowIdx)}
                            aria-label={`Delete row ${rowIdx + 1}`}
                            className="text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Bottom padding for scroll breathing room */}
        <div className="h-4" />
      </div>
    </ScrollArea>
  );
}
