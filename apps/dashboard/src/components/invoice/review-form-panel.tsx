"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Checkbox } from "@/components/ui/checkbox";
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

/** Detail fields shown in the card grid (excludes description + total which are in the top row). */
const LINE_ITEM_DETAIL_FIELDS: LineItemColumn[] = [
  { field: "quantity", ocrKey: "quantity", label: "Qty", type: "number", width: "" },
  { field: "unit_price", ocrKey: "unit_price", label: "Unit Price", type: "currency", width: "" },
  { field: "unit", ocrKey: "unit_of_measure", label: "Unit", type: "text", width: "" },
  { field: "category", ocrKey: "category", label: "Category", type: "text", width: "" },
  { field: "item_code", ocrKey: "item_code", label: "Item Code", type: "text", width: "" },
];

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
 */
function getDisplayLineItems(
  invoice: InvoiceWithLineItems,
): Array<Record<string, unknown> & { id: string; sort_order: number }> {
  if (invoice.line_items && invoice.line_items.length > 0) {
    return invoice.line_items as unknown as Array<
      Record<string, unknown> & { id: string; sort_order: number }
    >;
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
      category: src.category ?? null,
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
    if (fieldMapping) {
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

    if (fieldMapping) {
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
    [],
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
  const [defaultCodingRows, setDefaultCodingRows] = useState<Set<number>>(new Set());

  const visibleDetailFields = useMemo(() => {
    const base = LINE_ITEM_DETAIL_FIELDS.filter(
      (col) => !hiddenLineItemFields.has(col.field),
    );
    const custom = customLineItemFields
      .filter((f) => !hiddenLineItemFields.has(`custom_li_${f.label.toLowerCase().replace(/\s+/g, "_")}`))
      .map((f) => ({
        field: `custom_li_${f.label.toLowerCase().replace(/\s+/g, "_")}`,
        ocrKey: "",
        label: f.label,
        type: f.type,
        width: "",
      }));
    return [...base, ...custom];
  }, [customLineItemFields, hiddenLineItemFields]);

  const handleAddLineItemField = useCallback(
    (label: string, type: "text" | "number" | "currency") => {
      setCustomLineItemFields((prev) => [...prev, { label, type }]);
    },
    [],
  );

  const handleDeleteLineItemField = useCallback((fieldKey: string) => {
    setHiddenLineItemFields((prev) => new Set(prev).add(fieldKey));
  }, []);

  const toggleDefaultCoding = useCallback((rowIdx: number) => {
    setDefaultCodingRows((prev) => {
      const next = new Set(prev);
      if (next.has(rowIdx)) {
        next.delete(rowIdx);
      } else {
        next.add(rowIdx);
      }
      return next;
    });
  }, []);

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

  // Only render fields that actually have extracted / edited / pending values.
  // The "configure fields" panel is the path for surfacing missing fields;
  // the review form is for verifying what the LLM extracted, not for eyeballing
  // 20 blank inputs per section.
  const visibleFieldsBySection = useMemo(() => {
    const isEmpty = (v: unknown): boolean =>
      v === null
      || v === undefined
      || v === ""
      // Literal "null"/"undefined" strings slip through when an older
      // persistence path stringified a null JS value (e.g. via String(null)
      // in a non-idempotent ValueCaster). Treat them as empty here rather
      // than display garbage to the user.
      || v === "null"
      || v === "undefined";

    return sections.map((section) =>
      section.fields.filter((fieldKey) => {
        const value = resolveValue(invoice, fieldKey);
        if (!isEmpty(value)) return true;
        const pending = pendingFieldByKey.get(fieldKey);
        return !!pending;
      }),
    );
  }, [sections, invoice, pendingFieldByKey]);

  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-6 p-4">
        {sections.map((section, sIdx) => {
          const counts = sectionCounts[sIdx]!;
          const visibleFields = visibleFieldsBySection[sIdx]!;
          // Hide sections that end up with zero visible fields after the
          // extracted-only filter. Users add missing fields via the
          // Configure Fields panel, not by looking at a sea of blanks.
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
                          const cellValue = get(col.field);
                          return (
                            <div key={col.field} className="group/lifield flex flex-col gap-1.5">
                              <div className="flex items-center gap-1.5">
                                <Label className="text-sm text-muted-foreground">
                                  {col.label}
                                </Label>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteLineItemField(col.field)}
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
                                  handleLineItemFieldChange(rowIdx, col.field, e.target.value)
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

                      {/* Save as default checkbox — left untouched per plan. */}
                      <label className="mt-4 flex items-center gap-2.5 cursor-pointer">
                        <Checkbox
                          checked={defaultCodingRows.has(rowIdx)}
                          onCheckedChange={() => toggleDefaultCoding(rowIdx)}
                        />
                        <span className="text-sm text-muted-foreground">
                          Save as default coding for future invoices
                        </span>
                      </label>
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
