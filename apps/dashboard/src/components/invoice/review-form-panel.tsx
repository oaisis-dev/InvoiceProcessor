"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { InvoiceWithLineItems, InvoiceLineItem } from "@/types/database";
import type { DataType, PendingField } from "./configure-fields-types";
import type { FieldMappingResponse } from "./configure-fields-sheet";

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
  // Canonical key is subtotal_amount (matches system_canonical_fields seed
  // and normalized_document.details). "subtotal" was a pre-Phase-0b alias
  // that silently broke the form's Subtotal field lookup.
  subtotal_amount: { label: "Subtotal", type: "currency" },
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
  custom?: boolean;
};

const DEFAULT_SECTIONS: SectionDef[] = [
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
    fields: [
      "subtotal_amount",
      "tax_amount",
      "tax_rate",
      "total_amount",
      "currency",
    ],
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
  /**
   * When set, the column is sourced from `item.extra[<extraKey>]` rather
   * than a top-level field. Used for line-item canonical fields whose
   * values still live in the per-row extras dict (either because the org
   * canonical column wasn't promoted yet, or because the field is staged
   * via the Configure Fields sheet and hasn't been Approved yet).
   */
  extraKey?: string;
  /** When set, the × button removes the pending draft from pendingConfig
   *  via onRemovePendingField(tempId) instead of toggling local hide. */
  pendingTempId?: string;
};

// Line-item columns rendered in the review form. `Category` was a holdover
// from the classification/category-rules era; v1 explicitly deferred that
// feature (see "Deferred" in the configurable-extraction plan) so the
// hardcoded input never populated and confused reviewers. Removed from
// both the header row and the per-row detail grid.
const LINE_ITEM_COLUMNS: LineItemColumn[] = [
  { field: "description", ocrKey: "description", label: "Description", type: "text", width: "min-w-[180px]" },
  { field: "quantity", ocrKey: "quantity", label: "Qty", type: "number", width: "w-20" },
  { field: "unit_price", ocrKey: "unit_price", label: "Unit Price", type: "currency", width: "w-24" },
  { field: "extended_price", ocrKey: "extended_price", label: "Total", type: "currency", width: "w-24" },
  { field: "unit", ocrKey: "unit", label: "Unit", type: "text", width: "w-20" },
  { field: "item_code", ocrKey: "item_code", label: "Item Code", type: "text", width: "w-24" },
];

/** Detail fields shown in the card grid (excludes description + total which are in the top row). */
const LINE_ITEM_DETAIL_FIELDS: LineItemColumn[] = [
  { field: "quantity", ocrKey: "quantity", label: "Qty", type: "number", width: "" },
  { field: "unit_price", ocrKey: "unit_price", label: "Unit Price", type: "currency", width: "" },
  { field: "unit", ocrKey: "unit", label: "Unit", type: "text", width: "" },
  { field: "item_code", ocrKey: "item_code", label: "Item Code", type: "text", width: "" },
];

/** Map a PendingField.data_type onto the LineItemColumn type space. The
 *  column renderer only knows three types — text/number/currency — so the
 *  richer set (date/boolean/string) collapses to text. */
function dataTypeToColumnType(
  dt: PendingField["data_type"],
): "text" | "number" | "currency" {
  if (dt === "currency_amount") return "currency";
  if (dt === "number") return "number";
  return "text";
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Canonical values source post-Phase-0b: `normalized_document.details`.
 *
 * Pre-Phase-0b fallbacks (raw_extraction.invoices[i].extraction /
 * raw_extraction.extraction / raw_extraction.header) are all obsolete —
 * the worker no longer writes those shapes. `raw_extraction.details` now
 * holds LITERAL PDF labels (audit only), not canonical values.
 */
function getNormalizedDetails(
  invoice: InvoiceWithLineItems,
): Record<string, unknown> | null {
  const normalized = invoice.normalized_document as
    | Record<string, unknown>
    | null
    | undefined;
  if (!normalized || typeof normalized !== "object") return null;
  const details = normalized.details as Record<string, unknown> | undefined;
  if (!details || typeof details !== "object") return null;
  return details;
}

/**
 * Resolve a form field value.
 * Priority: top-level flat column > normalized_document.details > null.
 *
 * Flat columns (vendor_name, invoice_number, invoice_date, total_amount)
 * are promoted from details by the projector and stay in sync. We prefer
 * the top-level because user edits land there synchronously via
 * `PUT /api/invoices/[id]` before the JSONB details refetch arrives.
 */
function resolveValue(
  invoice: InvoiceWithLineItems,
  fieldKey: string,
): unknown {
  const record = invoice as Record<string, unknown>;
  const topLevel = record[fieldKey];
  if (topLevel !== undefined && topLevel !== null) return topLevel;

  const details = getNormalizedDetails(invoice);
  return details?.[fieldKey] ?? null;
}

/**
 * Build the displayed line items list.
 *
 * Persisted `invoice_line_items` rows are the source of truth; when
 * absent (edge case — normalize step skipped or failed), fall back to
 * `normalized_document.line_items[]` which carries the per-line canonical
 * values the engine computed but didn't persist for some reason.
 *
 * Extras backfill: `persistLineItems` (smart-extract.ts) currently doesn't
 * propagate `normalized_document.line_items[i].extra_fields` into the
 * `invoice_line_items.extra` JSONB column. Until that pipeline gap is
 * closed, merge the OCR-derived per-row extras into each DB row's `extra`
 * here so pending line-item canonical fields (bound to a printed label)
 * can find their per-row values. The DB row wins on conflict so once the
 * worker fix lands, this becomes a no-op.
 */
function getDisplayLineItems(
  invoice: InvoiceWithLineItems,
): Array<Record<string, unknown> & { id: string; sort_order: number }> {
  if (invoice.line_items && invoice.line_items.length > 0) {
    const normalized = invoice.normalized_document as
      | Record<string, unknown>
      | null
      | undefined;
    const normalizedItems = Array.isArray(normalized?.line_items)
      ? (normalized.line_items as Array<Record<string, unknown>>)
      : [];

    return invoice.line_items.map((row, idx) => {
      const dbRow = row as unknown as Record<string, unknown>;
      const dbExtra = (dbRow.extra ?? {}) as Record<string, unknown>;
      const normExtras = (normalizedItems[idx]?.extra_fields ?? {}) as Record<
        string,
        unknown
      >;
      const mergedExtra = { ...normExtras, ...dbExtra };
      return { ...dbRow, extra: mergedExtra } as unknown as Record<
        string,
        unknown
      > & { id: string; sort_order: number };
    });
  }

  const normalized = invoice.normalized_document as
    | Record<string, unknown>
    | null
    | undefined;
  const fallbackItems = normalized?.line_items;
  if (!Array.isArray(fallbackItems)) return [];

  return fallbackItems.map((item, idx) => {
    const src = (item ?? {}) as Record<string, unknown>;
    return {
      id: `normalized-${idx}`,
      invoice_id: invoice.id,
      sort_order: idx,
      description: src.description ?? null,
      quantity: src.quantity ?? null,
      unit_price: src.unit_price ?? null,
      extended_price: src.extended_price ?? null,
      unit: src.unit ?? null,
      item_code: src.item_code ?? null,
    };
  });
}

function formatForInput(value: unknown, type: FieldType): string {
  if (value == null) return "";
  // Guard against stringified-null values that slip through from older
  // persistence paths (e.g. String(null) → "null"). Rendering a textbox
  // that literally reads "null" is noise — show blank instead.
  if (value === "null" || value === "undefined") return "";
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
// Phase 8 — pending-field integration helpers
// ---------------------------------------------------------------------------

/** Stable default so consumers that don't pass pendingFields don't trigger
 *  new memo dependencies on every render. */
const EMPTY_PENDING: PendingField[] = [];

/** Maps the canonical `data_type` from Phase 7 drafts to the form's
 *  simpler FieldType used by the Input renderer. Everything unknown
 *  falls back to text. */
function pendingDataTypeToFieldType(t: DataType): FieldType {
  if (t === "currency_amount") return "currency";
  if (t === "number") return "number";
  if (t === "date") return "date";
  return "text";
}

/** Map org_sections.key → DEFAULT_SECTIONS title so pending fields appended
 *  via the sheet land under the right form section. Phase 8 keeps the four
 *  hardcoded display sections; the full switch to dynamic section rendering
 *  is a follow-up. */
const SECTION_KEY_TO_TITLE: Record<string, string> = {
  header: "Bill Details",
  summary: "Summary",
  line_item: "Line Items",
  // Common custom keys we seeded in Local Test Org:
  vendor: "Vendor",
  customer: "Customer",
};

function resolveSectionTitle(sectionKey: string): string | null {
  const k = sectionKey.toLowerCase();
  if (SECTION_KEY_TO_TITLE[k]) return SECTION_KEY_TO_TITLE[k]!;
  // Unknown section_key → Phase 8 can't render it (no section block exists).
  // Phase 8-follow-up will swap DEFAULT_SECTIONS for dynamic sections, at
  // which point this fallback goes away.
  return null;
}

function hasRenderableDynamicSections(
  fieldMapping: FieldMappingResponse | null,
): fieldMapping is FieldMappingResponse {
  if (!fieldMapping) return false;

  return fieldMapping.org_sections.some(
    (section) => section.is_active && section.key.toLowerCase() !== "line_item",
  );
}

// ---------------------------------------------------------------------------
// Completion badge
// ---------------------------------------------------------------------------

function CompletionBadge({ filled, total }: { filled: number; total: number }) {
  const allDone = filled === total;
  return (
    <span
      className={`ml-auto inline-flex items-center rounded-full px-2.5 py-0.5 text-sm font-medium ${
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
// Add Field Dialog (inline)
// ---------------------------------------------------------------------------

function AddFieldInline({
  sectionTitle,
  onAdd,
}: {
  sectionTitle: string;
  onAdd: (label: string, type: FieldType) => void;
}) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [type, setType] = useState<FieldType>("text");

  const handleSubmit = () => {
    const trimmed = label.trim();
    if (!trimmed) return;
    onAdd(trimmed, type);
    setLabel("");
    setType("text");
    setOpen(false);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground/60 hover:text-foreground transition-colors"
      >
        <Plus className="size-3" />
        Add field to {sectionTitle}
      </button>
    );
  }

  return (
    <div className="mt-2 flex items-end gap-2">
      <div className="flex flex-col gap-1">
        <Label className="text-[11px] text-muted-foreground">Field Name</Label>
        <Input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="e.g. Subvendor"
          className="h-7 w-40 text-xs"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === "Enter") handleSubmit();
            if (e.key === "Escape") setOpen(false);
          }}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label className="text-[11px] text-muted-foreground">Type</Label>
        <select
          value={type}
          onChange={(e) => setType(e.target.value as FieldType)}
          className="h-7 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="text">Text</option>
          <option value="number">Number</option>
          <option value="currency">Currency</option>
          <option value="date">Date</option>
        </select>
      </div>
      <Button size="xs" variant="outline" onClick={handleSubmit} className="h-7">
        Add
      </Button>
      <Button size="xs" variant="ghost" onClick={() => setOpen(false)} className="h-7 text-muted-foreground">
        Cancel
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Add Section Dialog (inline)
// ---------------------------------------------------------------------------

function AddSectionInline({
  onAdd,
}: {
  onAdd: (title: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");

  const handleSubmit = () => {
    const trimmed = title.trim();
    if (!trimmed) return;
    onAdd(trimmed);
    setTitle("");
    setOpen(false);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground/60 hover:text-foreground transition-colors"
      >
        <Plus className="size-3" />
        Add section
      </button>
    );
  }

  return (
    <div className="flex items-end gap-2">
      <div className="flex flex-col gap-1">
        <Label className="text-[11px] text-muted-foreground">Section Name</Label>
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Shipping"
          className="h-7 w-48 text-xs"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === "Enter") handleSubmit();
            if (e.key === "Escape") setOpen(false);
          }}
        />
      </div>
      <Button size="xs" variant="outline" onClick={handleSubmit} className="h-7">
        Add
      </Button>
      <Button size="xs" variant="ghost" onClick={() => setOpen(false)} className="h-7 text-muted-foreground">
        Cancel
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Add Line Item Field (inline)
// ---------------------------------------------------------------------------

function AddLineItemFieldInline({
  onAdd,
}: {
  onAdd: (label: string, type: "text" | "number" | "currency") => void;
}) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [type, setType] = useState<"text" | "number" | "currency">("text");

  const handleSubmit = () => {
    const trimmed = label.trim();
    if (!trimmed) return;
    onAdd(trimmed, type);
    setLabel("");
    setType("text");
    setOpen(false);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 inline-flex items-center gap-1 text-[11px] text-muted-foreground/50 hover:text-foreground transition-colors"
      >
        <Plus className="size-2.5" />
        Add field
      </button>
    );
  }

  return (
    <div className="mt-2 flex items-end gap-2">
      <div className="flex flex-col gap-1">
        <Label className="text-[11px] text-muted-foreground">Field Name</Label>
        <Input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="e.g. GL Code"
          className="h-7 w-32 text-xs"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === "Enter") handleSubmit();
            if (e.key === "Escape") setOpen(false);
          }}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label className="text-[11px] text-muted-foreground">Type</Label>
        <select
          value={type}
          onChange={(e) => setType(e.target.value as "text" | "number" | "currency")}
          className="h-7 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="text">Text</option>
          <option value="number">Number</option>
          <option value="currency">Currency</option>
        </select>
      </div>
      <Button size="xs" variant="outline" onClick={handleSubmit} className="h-7">
        Add
      </Button>
      <Button size="xs" variant="ghost" onClick={() => setOpen(false)} className="h-7 text-muted-foreground">
        Cancel
      </Button>
    </div>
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
  /**
   * Staged canonical fields added via the Configure Fields sheet. Each one
   * is appended to the matching section (via section_key) and rendered
   * alongside persisted fields with a Pending badge. Atomic Approve
   * persists these to org_canonical_fields (scope=org) or
   * normalized_document.details.extra_fields (scope=invoice) — neither
   * happens inside this component.
   */
  pendingFields?: PendingField[];
  /**
   * Drop a pending draft from the parent's `pendingConfig.fields`. Required
   * for the form's × button on Pending rows to round-trip back into the
   * Configure Fields modal — without it, removing a pending field here only
   * hides it locally and the entry stays staged (so Approve still creates
   * it, and re-adding either silently dedupes or comes back hidden).
   */
  onRemovePendingField?: (tempId: string) => void;
  /**
   * When supplied, the form derives sections from `org_sections` and
   * populates each section with its canonical fields (system ∪ org).
   * When null, falls back to the hardcoded DEFAULT_SECTIONS — kept as a
   * safety net for tests and for the brief window before the field-mapping
   * fetch lands. The section_type=line_item slot is never rendered as a
   * section: line items have their own dedicated surface below.
   */
  fieldMapping?: FieldMappingResponse | null;
}

export function ReviewFormPanel({
  invoice,
  onMetadataChange,
  onLineItemChange,
  onAddLineItem,
  onDeleteLineItem,
  pendingFields = EMPTY_PENDING,
  onRemovePendingField,
  fieldMapping = null,
}: ReviewFormPanelProps) {
  // ------ Custom sections/fields state (local to this invoice session) ------
  const [customSections, setCustomSections] = useState<SectionDef[]>([]);
  const [customFields, setCustomFields] = useState<
    Record<string, { label: string; type: FieldType }[]>
  >({});
  const [hiddenFields, setHiddenFields] = useState<Set<string>>(new Set());
  const [hiddenSections, setHiddenSections] = useState<Set<string>>(new Set());

  // Group pending fields by the section title they target. When fieldMapping
  // is present, `section_key` → title is a 1:1 lookup (display_name on the
  // row). When absent (first render), fall back to the legacy alias table so
  // the pre-Phase-5c UX stays stable during loading.
  const pendingFieldsByTitle = useMemo(() => {
    const map = new Map<string, PendingField[]>();

    const resolveTitle = (sectionKey: string): string | null => {
      if (fieldMapping) {
        const section = fieldMapping.org_sections
          .filter((s) => s.is_active)
          .find((s) => s.key.toLowerCase() === sectionKey.toLowerCase());
        return section?.display_name ?? null;
      }
      return resolveSectionTitle(sectionKey);
    };

    for (const f of pendingFields) {
      const title = resolveTitle(f.section_key);
      if (!title) continue;
      if (!map.has(title)) map.set(title, []);
      map.get(title)!.push(f);
    }
    return map;
  }, [pendingFields, fieldMapping]);

  const sections = useMemo(() => {
    // Dynamic path — derive sections from `org_sections`, populate from
    // `system_fields ∪ org_fields` matched by section_type. Excludes
    // section.key === "line_item" because line items render in their own
    // dedicated surface below. Preserves hiddenSections / hiddenFields for
    // the in-session hide affordance.
    if (hasRenderableDynamicSections(fieldMapping)) {
      const activeSections = fieldMapping.org_sections
        .filter((s) => s.is_active && s.key.toLowerCase() !== "line_item")
        .sort((a, b) => a.sort_order - b.sort_order);

      const orgBySection = new Map<string, Set<string>>();
      for (const f of fieldMapping.org_fields) {
        if (!f.is_active) continue;
        const k = f.section_type.toLowerCase();
        if (!orgBySection.has(k)) orgBySection.set(k, new Set());
        orgBySection.get(k)!.add(f.field_key.toLowerCase());
      }

      return activeSections
        .map((section) => {
          const sectionKey = section.key.toLowerCase();
          const systemKeys = fieldMapping.system_fields
            .filter(
              (f) =>
                f.is_active
                && f.section_type.toLowerCase() === sectionKey
                // Skip system field_keys the org has overridden — org_fields
                // entry wins in the display.
                && !orgBySection.get(sectionKey)?.has(f.field_key.toLowerCase()),
            )
            .map((f) => f.field_key);
          const orgKeys = fieldMapping.org_fields
            .filter(
              (f) => f.is_active && f.section_type.toLowerCase() === sectionKey,
            )
            .map((f) => f.field_key);
          const pending = pendingFieldsByTitle.get(section.display_name) ?? [];
          const allFields = [
            ...systemKeys,
            ...orgKeys,
            ...pending.map((p) => p.field_key),
          ].filter(
            (f) => !hiddenFields.has(`${section.display_name}::${f}`),
          );
          return {
            title: section.display_name,
            fields: allFields,
            custom: !section.is_system,
          };
        })
        .filter((s) => !hiddenSections.has(s.title));
    }

    // Fallback — field-mapping hasn't loaded yet. Render the hardcoded
    // DEFAULT_SECTIONS so the form isn't blank during the first fetch.
    const merged = DEFAULT_SECTIONS.map((s) => {
      const extra = customFields[s.title] ?? [];
      const pending = pendingFieldsByTitle.get(s.title) ?? [];
      const pendingKeys = pending.map((p) => p.field_key);
      const allFields = [
        ...s.fields,
        ...extra.map((f) => `custom_${f.label.toLowerCase().replace(/\s+/g, "_")}`),
        ...pendingKeys,
      ];
      return {
        ...s,
        fields: allFields.filter((f) => !hiddenFields.has(`${s.title}::${f}`)),
      };
    });
    const all = [
      ...merged,
      ...customSections.map((s) => ({
        ...s,
        fields: s.fields.filter((f) => !hiddenFields.has(`${s.title}::${f}`)),
      })),
    ];
    return all.filter((s) => !hiddenSections.has(s.title));
  }, [
    fieldMapping,
    customFields,
    customSections,
    hiddenFields,
    hiddenSections,
    pendingFieldsByTitle,
  ]);

  // Build a merged field map that includes canonical fields from field-mapping
  // + custom fields + pending drafts.
  //
  // Priority (later wins): hardcoded FIELD_MAP → system_fields → org_fields
  // → custom session fields → pending drafts. The hardcoded map supplies
  // types (currency/date/number) for seeded keys that the DB doesn't
  // directly encode; system/org rows override the label with the DB's
  // display_name. For keys only present in the DB (e.g. new org fields),
  // we fall back to `text` type until a richer type mapping is threaded.
  const fieldMap = useMemo(() => {
    const map: Record<string, { label: string; type: FieldType }> = {
      ...FIELD_MAP,
    };

    if (hasRenderableDynamicSections(fieldMapping)) {
      for (const f of fieldMapping.system_fields) {
        if (!f.is_active) continue;
        const existing = map[f.field_key];
        map[f.field_key] = {
          label: f.display_name,
          type: existing?.type ?? "text",
        };
      }
      for (const f of fieldMapping.org_fields) {
        if (!f.is_active) continue;
        const existing = map[f.field_key];
        map[f.field_key] = {
          label: f.display_name,
          type: existing?.type ?? "text",
        };
      }
    }

    for (const [, fields] of Object.entries(customFields)) {
      for (const f of fields) {
        const key = `custom_${f.label.toLowerCase().replace(/\s+/g, "_")}`;
        map[key] = { label: f.label, type: f.type };
      }
    }
    for (const s of customSections) {
      for (const key of s.fields) {
        if (!map[key]) {
          const label = key
            .replace(/^custom_/, "")
            .replace(/_/g, " ")
            .replace(/\b\w/g, (c) => c.toUpperCase());
          map[key] = { label, type: "text" };
        }
      }
    }
    // Pending canonical-field drafts from the Configure Fields sheet.
    for (const f of pendingFields) {
      map[f.field_key] = {
        label: f.display_name || f.field_key,
        type: pendingDataTypeToFieldType(f.data_type),
      };
    }
    return map;
  }, [fieldMapping, customFields, customSections, pendingFields]);

  // Lookup: field_key → matching pending draft. Used by the row renderer to
  // (a) pre-populate inputs from the binding's extracted value, and
  // (b) flag the row with a "Pending" indicator so reviewers know it hasn't
  // been persisted yet.
  const pendingFieldByKey = useMemo(() => {
    const map = new Map<string, PendingField>();
    for (const f of pendingFields) map.set(f.field_key, f);
    return map;
  }, [pendingFields]);

  const handleAddField = useCallback(
    (sectionTitle: string, label: string, type: FieldType) => {
      setCustomFields((prev) => ({
        ...prev,
        [sectionTitle]: [...(prev[sectionTitle] ?? []), { label, type }],
      }));
    },
    [],
  );

  const handleAddSection = useCallback((title: string) => {
    setCustomSections((prev) => [
      ...prev,
      { title, fields: [], custom: true },
    ]);
  }, []);

  const handleDeleteField = useCallback(
    (sectionTitle: string, fieldKey: string) => {
      // Pending field — drop it from the parent's pendingConfig so the
      // Configure Fields modal stays in sync, Approve doesn't persist a
      // ghost field, and re-adding the same key works (a stale hiddenFields
      // entry would otherwise suppress the re-render). hiddenFields is
      // session-only state for SYSTEM/ORG fields the user wants out of view;
      // pending drafts have authoritative state on the parent instead.
      const pending = pendingFieldByKey.get(fieldKey);
      if (pending && onRemovePendingField) {
        onRemovePendingField(pending.tempId);
        return;
      }
      // For custom fields, also remove from customFields state
      if (fieldKey.startsWith("custom_")) {
        setCustomFields((prev) => {
          const sectionFields = prev[sectionTitle] ?? [];
          const key = fieldKey.replace(/^custom_/, "").replace(/_/g, " ");
          return {
            ...prev,
            [sectionTitle]: sectionFields.filter(
              (f) => f.label.toLowerCase().replace(/\s+/g, "_") !== fieldKey.replace(/^custom_/, ""),
            ),
          };
        });
      }
      // Hide the field (works for both default and custom fields)
      setHiddenFields((prev) => new Set(prev).add(`${sectionTitle}::${fieldKey}`));
    },
    [pendingFieldByKey, onRemovePendingField],
  );

  const handleDeleteSection = useCallback((title: string) => {
    // Remove from custom sections if it's custom
    setCustomSections((prev) => prev.filter((s) => s.title !== title));
    // Hide default sections
    setHiddenSections((prev) => new Set(prev).add(title));
  }, []);

  // ------ Line item field customization -------------------------------------
  const [customLineItemFields, setCustomLineItemFields] = useState<
    { label: string; type: "text" | "number" | "currency" }[]
  >([]);
  const [hiddenLineItemFields, setHiddenLineItemFields] = useState<Set<string>>(new Set());

  const visibleDetailFields = useMemo<LineItemColumn[]>(() => {
    const base: LineItemColumn[] = LINE_ITEM_DETAIL_FIELDS.filter(
      (col) => !hiddenLineItemFields.has(col.field),
    );
    const custom: LineItemColumn[] = customLineItemFields
      .filter((f) => !hiddenLineItemFields.has(`custom_li_${f.label.toLowerCase().replace(/\s+/g, "_")}`))
      .map((f) => ({
        field: `custom_li_${f.label.toLowerCase().replace(/\s+/g, "_")}`,
        ocrKey: "",
        label: f.label,
        type: f.type,
        width: "",
      }));

    // Persisted canonical line-item fields (system + org) — surfaced after
    // a previous Approve created them. Without this branch, the column
    // disappears the moment the pending draft converts to a persisted row
    // because `pendingFields` is cleared but `org_fields` is never read
    // here. Org overrides system on a `field_key` collision (matches the
    // non-line_item section logic). Also skips any field_key already in
    // the hardcoded base (`quantity`, `unit_price`, `unit`, `item_code`)
    // — those columns render via the top-level path and shouldn't double
    // up under the extra-backed path.
    const persistedLineItem: LineItemColumn[] = [];
    if (fieldMapping) {
      // For each canonical line-item field, find the printed labels
      // bound to it via org_term_mappings. Falls back to the canonical
      // field_key when no mapping is bound (manual-entry fields).
      const labelsForField = new Map<string, string[]>();
      for (const m of fieldMapping.org_mappings ?? []) {
        if (!m.is_active || m.is_ignored) continue;
        if (!labelsForField.has(m.canonical_field_id)) {
          labelsForField.set(m.canonical_field_id, []);
        }
        labelsForField.get(m.canonical_field_id)!.push(m.match_value);
      }

      const baseKeys = new Set(
        LINE_ITEM_DETAIL_FIELDS.map((c) => c.field.toLowerCase()),
      );
      // Also include the description + extended_price keys rendered in the
      // top row of each line item — same dedup reasoning.
      baseKeys.add("description");
      baseKeys.add("extended_price");

      const orgKeys = new Set<string>();
      for (const f of fieldMapping.org_fields ?? []) {
        if (!f.is_active) continue;
        if (f.section_type.toLowerCase() !== "line_item") continue;
        if (hiddenLineItemFields.has(f.field_key)) continue;
        if (baseKeys.has(f.field_key.toLowerCase())) continue;
        const labels = labelsForField.get(f.id) ?? [];
        const extraKey = labels[0] ?? f.field_key;
        orgKeys.add(f.field_key.toLowerCase());
        persistedLineItem.push({
          field: f.field_key,
          ocrKey: extraKey,
          label: f.display_name,
          type: "text",
          width: "",
          extraKey,
        });
      }
      for (const f of fieldMapping.system_fields ?? []) {
        if (!f.is_active) continue;
        if (f.section_type.toLowerCase() !== "line_item") continue;
        if (orgKeys.has(f.field_key.toLowerCase())) continue; // org override wins
        if (hiddenLineItemFields.has(f.field_key)) continue;
        if (baseKeys.has(f.field_key.toLowerCase())) continue;
        const labels = labelsForField.get(f.id) ?? [];
        const extraKey = labels[0] ?? f.field_key;
        persistedLineItem.push({
          field: f.field_key,
          ocrKey: extraKey,
          label: f.display_name,
          type: "text",
          width: "",
          extraKey,
        });
      }
    }

    // Pending canonical line-item fields staged via the Configure Fields
    // sheet. Render as additional columns in the per-row detail grid until
    // Approve promotes them. Values live in `item.extra[<binding.label>]`
    // (raw OCR label) until the next pipeline run rewrites them under the
    // canonical field_key. Falls back to `item.extra[field_key]` so a future
    // pipeline run that has already promoted them still resolves.
    //
    // Skip pending entries whose field_key already exists in the persisted
    // list — happens during the brief window between persistAll resolving
    // and the parent dropping pendingConfig. Otherwise the column would
    // double-render (once persisted, once pending) and the user would see
    // their new field listed twice.
    const persistedKeys = new Set(persistedLineItem.map((c) => c.field));
    const pendingLineItem: LineItemColumn[] = pendingFields
      .filter((p) => p.section_key === "line_item")
      .filter((p) => !hiddenLineItemFields.has(p.field_key))
      .filter((p) => !persistedKeys.has(p.field_key))
      .map((p) => {
        const extraKey =
          p.binding?.kind === "extracted" || p.binding?.kind === "custom"
            ? p.binding.label
            : p.field_key;
        return {
          field: p.field_key,
          ocrKey: extraKey,
          label: p.display_name,
          type: dataTypeToColumnType(p.data_type),
          width: "",
          extraKey,
          pendingTempId: p.tempId,
        };
      });

    return [...base, ...custom, ...persistedLineItem, ...pendingLineItem];
  }, [customLineItemFields, hiddenLineItemFields, pendingFields, fieldMapping]);

  const handleAddLineItemField = useCallback(
    (label: string, type: "text" | "number" | "currency") => {
      setCustomLineItemFields((prev) => [...prev, { label, type }]);
    },
    [],
  );

  const handleDeleteLineItemField = useCallback(
    (col: { field: string; pendingTempId?: string }) => {
      // Pending column → drop from pendingConfig, same routing as the
      // header sections' × button. Otherwise hide locally.
      if (col.pendingTempId && onRemovePendingField) {
        onRemovePendingField(col.pendingTempId);
        return;
      }
      setHiddenLineItemFields((prev) => new Set(prev).add(col.field));
    },
    [onRemovePendingField],
  );

  // ------ Displayed line items (DB rows, or OCR fallback) ------------------
  const displayLineItems = useMemo(
    () => getDisplayLineItems(invoice),
    [invoice],
  );

  // ------ Completion counts per section ------------------------------------

  const sectionCounts = useMemo(() => {
    return sections.map((section) => {
      let filled = 0;
      for (const key of section.fields) {
        const val = resolveValue(invoice, key);
        if (val != null && val !== "") filled++;
      }
      return { filled, total: section.fields.length };
    });
  }, [invoice, sections]);

  // ------ Metadata field change handler ------------------------------------

  const handleFieldChange = useCallback(
    (fieldKey: string, rawValue: string) => {
      const meta = fieldMap[fieldKey];
      const parsed = parseInputValue(rawValue, meta?.type ?? "text");
      onMetadataChange(fieldKey, parsed);
    },
    [onMetadataChange, fieldMap],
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

  // Render every field declared in the section's config — `sections` already
  // derives from `system_fields ∪ org_fields` per `org_sections`, so each
  // key here is an expected slot. Empty inputs are fine; the reviewer can
  // fill them in (manual entry for fields the LLM couldn't bind). Only
  // fields NOT in config stay hidden, and those never make it into
  // `sections.fields` in the first place. Empty sections still hide, but
  // that's rare since config typically has at least one field per section.
  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-6 p-4">
        {sections.map((section, sIdx) => {
          const counts = sectionCounts[sIdx]!;
          const visibleFields = section.fields;
          if (visibleFields.length === 0) return null;
          return (
            <div key={section.title}>
              {sIdx > 0 && <Separator className="mb-6" />}

              {/* Section header */}
              <div className="mb-4 flex items-center group/section">
                <h3 className="text-lg font-bold text-foreground">
                  {section.title}
                </h3>
                <button
                  type="button"
                  onClick={() => handleDeleteSection(section.title)}
                  className="ml-2 opacity-0 group-hover/section:opacity-100 transition-opacity text-muted-foreground/50 hover:text-destructive"
                  title={`Remove ${section.title} section`}
                >
                  <X className="size-4" />
                </button>
                {section.fields.length > 0 && (
                  <CompletionBadge filled={counts.filled} total={counts.total} />
                )}
              </div>

              {/* Fields — only those with extracted / edited / pending values */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {visibleFields.map((fieldKey) => {
                  const meta = fieldMap[fieldKey] ?? {
                    label: fieldKey,
                    type: "text" as FieldType,
                  };
                  const pending = pendingFieldByKey.get(fieldKey);
                  let value = resolveValue(invoice, fieldKey);
                  // Pre-populate pending fields with the binding's extracted
                  // value when no user edit exists yet. Once the user types,
                  // editedMetadata[fieldKey] takes over via resolveValue's
                  // topLevel branch (editedMetadata is spread into the merged
                  // invoice by ReviewPageClient).
                  if (
                    pending &&
                    (value === null || value === undefined || value === "") &&
                    pending.binding?.kind === "extracted"
                  ) {
                    value = pending.binding.value;
                  }

                  return (
                    <div key={fieldKey} className="group/field flex flex-col gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <Label
                          htmlFor={`review-${fieldKey}`}
                          className="text-sm text-muted-foreground"
                        >
                          {meta.label}
                        </Label>
                        {pending ? (
                          <span
                            className="rounded border border-amber-500/40 bg-amber-50 px-1 py-0 text-[10px] font-medium text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
                            title="Staged in Configure Fields — persists on Approve"
                          >
                            Pending
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => handleDeleteField(section.title, fieldKey)}
                          className="opacity-0 group-hover/field:opacity-100 transition-opacity text-muted-foreground/50 hover:text-destructive"
                          title={`Remove ${meta.label}`}
                        >
                          <X className="size-4" />
                        </button>
                      </div>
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
                        className="h-10 text-base"
                      />
                    </div>
                  );
                })}
              </div>

              {/* Phase 6: inline "+ Add field to X" affordance hidden.
                  Users manage canonical fields via the Configure fields panel
                  (opened from the footer). Editor arrives in Phase 7. */}
            </div>
          );
        })}

        {/* Phase 6: inline "+ Add new section" affordance hidden.
            Custom sections will be created via the Configure fields panel
            (Phase 7). Seeded system sections (Vendor/Customer/Bill Details/
            Summary) stay rendered above. */}
        <Separator className="mb-0" />

        {/* ---- Line Items Section ---- */}
        <Separator className="mb-0" />

        <div>
          <div className="mb-4 flex items-center">
            <h3 className="text-lg font-bold text-foreground">
              Line Items
              <span className="ml-2 text-sm font-normal text-muted-foreground">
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
            <div className="flex flex-col gap-3">
              {displayLineItems.map((item, rowIdx) => {
                const get = (field: string) => {
                  const v = (item as Record<string, unknown>)[field];
                  return v != null ? String(v) : "";
                };

                return (
                  <div
                    key={(item.id as string) ?? `row-${rowIdx}`}
                    className="rounded-lg border border-[var(--dashboard-hairline)] bg-background"
                  >
                    {/* Top row: row number, description, amount, actions */}
                    <div className="flex items-center gap-3 border-b border-[var(--dashboard-hairline)] px-4 py-3">
                      <span className="shrink-0 text-base font-semibold text-muted-foreground tabular-nums w-8">
                        {String(rowIdx + 1).padStart(2, "0")}
                      </span>
                      <Input
                        value={get("description")}
                        onChange={(e) =>
                          handleLineItemFieldChange(rowIdx, "description", e.target.value)
                        }
                        placeholder="Description"
                        className="h-10 flex-1 border-0 bg-transparent px-2 text-base font-medium shadow-none focus-visible:ring-1"
                      />
                      <Input
                        type="number"
                        step="0.01"
                        value={get("extended_price")}
                        onChange={(e) =>
                          handleLineItemFieldChange(rowIdx, "extended_price", e.target.value)
                        }
                        placeholder="$0.00"
                        className="h-10 w-[160px] shrink-0 border-0 bg-transparent px-2 text-right text-base font-medium shadow-none focus-visible:ring-1"
                      />
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => handleDeleteRow(rowIdx)}
                        aria-label={`Delete row ${rowIdx + 1}`}
                        className="shrink-0 text-muted-foreground hover:text-destructive size-8"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>

                    {/* Detail fields grid */}
                    <div className="px-4 py-3">
                      <div className="grid grid-cols-3 gap-3">
                        {visibleDetailFields.map((col) => {
                          // Extra-backed columns (pending line-item canonical
                          // fields) read/write through item.extra; everything
                          // else uses the existing top-level path.
                          const isExtraBacked = !!col.extraKey;
                          const extra = ((item as Record<string, unknown>)
                            .extra ?? {}) as Record<string, unknown>;
                          const cellValue = isExtraBacked
                            ? String(
                                extra[col.field] ??
                                  extra[col.extraKey!] ??
                                  "",
                              )
                            : get(col.field);
                          const fieldPath = isExtraBacked
                            ? `extra.${col.extraKey ?? col.field}`
                            : col.field;
                          return (
                            <div key={col.field} className="group/lifield flex flex-col gap-1.5">
                              <div className="flex items-center gap-1.5">
                                <Label className="text-sm text-muted-foreground">
                                  {col.label}
                                </Label>
                                {col.pendingTempId ? (
                                  <span
                                    className="rounded border border-amber-500/40 bg-amber-50 px-1 py-0 text-[10px] font-medium text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
                                    title="Staged in Configure Fields — persists on Approve"
                                  >
                                    Pending
                                  </span>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteLineItemField(col)}
                                  className="opacity-0 group-hover/lifield:opacity-100 transition-opacity text-muted-foreground/50 hover:text-destructive"
                                  title={`Remove ${col.label}`}
                                >
                                  <X className="size-4" />
                                </button>
                              </div>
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
                                value={cellValue}
                                onChange={(e) =>
                                  handleLineItemFieldChange(rowIdx, fieldPath, e.target.value)
                                }
                                placeholder={col.label}
                                className="h-10 text-sm"
                              />
                            </div>
                          );
                        })}
                      </div>

                      {/* Phase 6: inline per-line "+ Add field" hidden.
                          Line-item custom columns are deferred post-v1
                          (invoice_line_items.extra stays reserved). */}

                      {/* "Save as default coding" checkbox removed —
                          classification feature deferred out of v1 and the
                          checkbox was never wired to a real save path. */}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Bottom padding for scroll breathing room */}
        <div className="h-4" />
      </div>
    </ScrollArea>
  );
}
