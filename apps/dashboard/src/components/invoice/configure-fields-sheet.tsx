"use client";

/**
 * ConfigureFieldsSheet — Phase 6 read-only shell; Phase 7 editor layer.
 *
 * Phase 7 adds (inside the same Sheet):
 *   - per-row expand-to-edit for PENDING fields (PersistedFieldRow stays
 *     read-only; persisted edits still route to /settings/data-model/fields)
 *   - per-section "+ Add field to X" inline form with Bind/New toggle
 *   - "+ Create new section" inline form (hits POST /api/org/sections
 *     immediately; sections aren't staged)
 *   - scope toggle (Save to organization / this invoice only) + Apply button
 *     in the footer. Apply commits the staged drafts to the parent
 *     (ReviewPageClient.pendingConfig) and closes the sheet. No DB writes
 *     until Phase 9's atomic Approve.
 */

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Plus } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "@/lib/toast";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { InvoiceWithLineItems } from "@/types/database";

import {
  PendingFieldRow,
  PersistedFieldRow,
} from "./configure-fields-row";
import { AddFieldInline } from "./configure-fields-add-field";
import { CreateSectionInline } from "./configure-fields-create-section";
import {
  type DataType,
  type PendingConfig,
  type PendingField,
} from "./configure-fields-types";
import {
  computeBoundLabels,
  computeUnboundForSection,
  slugifyLabel,
  type UnboundLabel,
} from "./configure-fields-utils";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface OrgSection {
  id: string;
  key: string;
  display_name: string;
  sort_order: number;
  is_active: boolean;
  is_system: boolean;
}

interface OrgField {
  id: string;
  org_id: string;
  section_type: string;
  field_key: string;
  display_name: string;
  value_type_id: string;
  is_active: boolean;
}

/**
 * System-seeded canonical field — shared catalog; rows have no org_id and
 * are read-only from the dashboard. We merge these alongside org_fields so
 * operators see "Header: vendor_name, invoice_number, …" and not just the
 * handful of custom additions their org has made.
 */
interface SystemField {
  id: string;
  section_type: string;
  field_key: string;
  display_name: string;
  value_type_id: string;
  is_active: boolean;
}

interface OrgMapping {
  id: string;
  org_id: string;
  canonical_field_id: string;
  match_value: string;
  is_active: boolean;
  is_ignored: boolean;
}

/**
 * Shape returned by `/api/invoices/[id]/field-mapping`. Exported so the
 * review-page-client can share the same fetch keyspace (TanStack dedupes)
 * and pass system + org fields into the dynamic form sections.
 */
export interface FieldMappingResponse {
  org_fields: OrgField[];
  system_fields: SystemField[];
  org_mappings: OrgMapping[];
  org_sections: OrgSection[];
}

interface ConfigureFieldsSheetProps {
  invoice: InvoiceWithLineItems | null;
  invoiceId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: PendingConfig;
  onPendingChange: (next: PendingConfig) => void;
}

// ---------------------------------------------------------------------------
// Public helpers (used by the review-page-client to compute unbound count)
// ---------------------------------------------------------------------------

/**
 * Unbound PDF labels live in two places on the canonical model:
 *   - header/summary extras → `normalized_document.details.extra_fields`
 *   - per-line extras       → `normalized_document.line_items[i].extra_fields`
 *
 * Per-line extras are unioned across rows (first occurrence wins for sample
 * value), mirroring the testsheet Field Map panel — the picker shows one
 * row per distinct label, not per (row, label) pair.
 *
 * Pre-Phase-0b rows are tagged `_legacy_shape` on `raw_extraction` and have
 * no extras surfaced here.
 */
export function extractUnboundLabels(
  invoice: InvoiceWithLineItems | null,
): UnboundLabel[] {
  if (!invoice) return [];
  const normalized = invoice.normalized_document as
    | Record<string, unknown>
    | null;
  if (!normalized || typeof normalized !== "object") return [];

  const out: UnboundLabel[] = [];

  const details = normalized.details as Record<string, unknown> | undefined;
  const headerExtras = details?.extra_fields as
    | Record<string, unknown>
    | undefined;
  if (headerExtras && typeof headerExtras === "object") {
    for (const [label, v] of Object.entries(headerExtras)) {
      if (v === null || v === undefined || v === "") continue;
      out.push({
        section_key: "header",
        label,
        value: typeof v === "string" ? v : JSON.stringify(v),
      });
    }
  }

  const lineItems = normalized.line_items;
  if (Array.isArray(lineItems)) {
    const seen = new Set<string>();
    for (const li of lineItems) {
      if (!li || typeof li !== "object") continue;
      const liExtras = (li as Record<string, unknown>).extra_fields as
        | Record<string, unknown>
        | undefined;
      if (!liExtras || typeof liExtras !== "object") continue;
      for (const [label, v] of Object.entries(liExtras)) {
        if (v === null || v === undefined || v === "") continue;
        if (seen.has(label)) continue;
        seen.add(label);
        out.push({
          section_key: "line_item",
          label,
          value: typeof v === "string" ? v : JSON.stringify(v),
        });
      }
    }
  }

  return out;
}

/**
 * One row rendered inside the Configure Fields panel for a given section.
 * `origin` distinguishes the immutable system catalog rows from org rows
 * (which are editable / removable) — UI uses this to gate the × button.
 */
export interface DisplayField {
  id: string;
  field_key: string;
  display_name: string;
  value_type_id: string;
  origin: "system" | "org";
}

interface SectionWithFields {
  section: OrgSection;
  fields: DisplayField[];
}

/**
 * Merge system + org canonical fields under each active section.
 *
 * Deduplication: if an org field shares a `field_key` with a system field
 * in the same section, the org row wins (it's the override). Applies
 * case-insensitively to mirror the DB partial unique index on
 * (org_id, LOWER(field_key)).
 */
export function groupFieldsBySection(
  sections: OrgSection[],
  orgFields: OrgField[],
  systemFields: SystemField[] = [],
): SectionWithFields[] {
  const activeSections = sections
    .filter((s) => s.is_active)
    .sort((a, b) => a.sort_order - b.sort_order);

  // Org fields keyed by `section:field_key` so we can skip the matching
  // system row during the merge.
  const orgKeyIndex = new Set<string>();
  for (const f of orgFields) {
    if (!f.is_active) continue;
    orgKeyIndex.add(
      `${f.section_type.toLowerCase()}:${f.field_key.toLowerCase()}`,
    );
  }

  const byKey = new Map<string, DisplayField[]>();
  const push = (sectionType: string, row: DisplayField) => {
    const key = sectionType.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key)!.push(row);
  };

  for (const f of systemFields) {
    if (!f.is_active) continue;
    const slot = `${f.section_type.toLowerCase()}:${f.field_key.toLowerCase()}`;
    if (orgKeyIndex.has(slot)) continue; // org override wins
    push(f.section_type, {
      id: f.id,
      field_key: f.field_key,
      display_name: f.display_name,
      value_type_id: f.value_type_id,
      origin: "system",
    });
  }
  for (const f of orgFields) {
    if (!f.is_active) continue;
    push(f.section_type, {
      id: f.id,
      field_key: f.field_key,
      display_name: f.display_name,
      value_type_id: f.value_type_id,
      origin: "org",
    });
  }

  return activeSections.map((section) => ({
    section,
    fields: (byKey.get(section.key.toLowerCase()) ?? []).sort((a, b) =>
      a.display_name.localeCompare(b.display_name),
    ),
  }));
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ConfigureFieldsSheet({
  invoice,
  invoiceId,
  open,
  onOpenChange,
  pending,
  onPendingChange,
}: ConfigureFieldsSheetProps) {
  const { data, isLoading, isError } = useQuery<FieldMappingResponse>({
    queryKey: ["field-mapping", invoiceId],
    queryFn: async () => {
      if (!invoiceId) throw new Error("No invoice selected");
      const res = await fetch(`/api/invoices/${invoiceId}/field-mapping`);
      if (!res.ok) throw new Error("Failed to load field mapping");
      return res.json();
    },
    enabled: open && !!invoiceId,
    staleTime: 30_000,
  });

  const grouped = useMemo(
    () =>
      data
        ? groupFieldsBySection(
            data.org_sections ?? [],
            data.org_fields ?? [],
            data.system_fields ?? [],
          )
        : [],
    [data],
  );

  const extras = useMemo(() => extractUnboundLabels(invoice), [invoice]);

  const sectionOptions = useMemo(
    () =>
      grouped.map(({ section }) => ({
        key: section.key,
        display_name: section.display_name,
      })),
    [grouped],
  );

  const existingSectionKeys = useMemo(
    () => new Set(sectionOptions.map((s) => s.key.toLowerCase())),
    [sectionOptions],
  );

  const boundLabelsLower = useMemo(
    () =>
      computeBoundLabels({
        orgMappings: data?.org_mappings ?? [],
        orgFields: data?.org_fields ?? [],
        pendingFields: pending.fields,
      }),
    [data, pending.fields],
  );

  const unboundLabels = useMemo(
    () => computeUnboundForSection({ extras, boundLabelsLower }),
    [extras, boundLabelsLower],
  );

  const takenFieldKeys = useMemo(() => {
    const set = new Set<string>();
    for (const f of data?.org_fields ?? []) set.add(f.field_key.toLowerCase());
    for (const f of pending.fields) set.add(f.field_key.toLowerCase());
    return set;
  }, [data, pending.fields]);

  const addPendingField = (draft: PendingField) => {
    onPendingChange({ ...pending, fields: [...pending.fields, draft] });
  };

  const editPendingField = (updated: PendingField) => {
    onPendingChange({
      ...pending,
      fields: pending.fields.map((f) =>
        f.tempId === updated.tempId ? updated : f,
      ),
    });
  };

  const removePendingField = (tempId: string) => {
    onPendingChange({
      ...pending,
      fields: pending.fields.filter((f) => f.tempId !== tempId),
    });
  };

  const pendingFieldsBySection = useMemo(() => {
    const map = new Map<string, PendingField[]>();
    for (const f of pending.fields) {
      const k = f.section_key.toLowerCase();
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(f);
    }
    return map;
  }, [pending.fields]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-[min(92vw,720px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
      >
        <SheetHeader className="shrink-0 gap-1.5 border-b px-6 py-4 text-left">
          <SheetTitle>Configure fields</SheetTitle>
          <SheetDescription>
            Add canonical fields, bind extracted labels, and create new
            sections. Changes stage locally and persist when you approve.
          </SheetDescription>
        </SheetHeader>

        {isLoading ? (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : isError ? (
          <div className="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground">
            Couldn&apos;t load the field list. Try reopening the panel.
          </div>
        ) : (
          <>
            <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
              <div className="min-w-0 space-y-6 px-6 py-4">
                {grouped.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No sections configured yet.
                  </p>
                ) : (
                  grouped.map(({ section, fields }) => {
                    // Line-item sections bind from per-line extras; every
                    // other section (header / summary / custom) binds from
                    // the header/summary extras pool. Computed inline so the
                    // dependency on `unboundLabels` is obvious in review.
                    const sectionKey: UnboundLabel["section_key"] =
                      section.key.toLowerCase() === "line_item"
                        ? "line_item"
                        : "header";
                    const sectionUnbound = unboundLabels.filter(
                      (u) => u.section_key === sectionKey,
                    );
                    return (
                      <SectionBlock
                        key={section.id}
                        section={section}
                        fields={fields}
                        pendingFields={
                          pendingFieldsBySection.get(section.key.toLowerCase()) ?? []
                        }
                        sectionOptions={sectionOptions}
                        unboundLabels={sectionUnbound}
                        takenFieldKeys={takenFieldKeys}
                        onAddPending={addPendingField}
                        onEditPending={editPendingField}
                        onRemovePending={(tempId) => removePendingField(tempId)}
                      />
                    );
                  })
                )}

                <CreateSectionInline
                  existingKeys={existingSectionKeys}
                  invoiceId={invoiceId}
                />
              </div>

              <div className="min-w-0 border-t px-6 py-4">
                <div className="mb-2 flex items-center justify-between">
                  <h4 className="text-sm font-medium text-foreground">
                    Unbound in extraction
                  </h4>
                  <span className="text-xs text-muted-foreground">
                    {unboundLabels.length} label
                    {unboundLabels.length === 1 ? "" : "s"}
                  </span>
                </div>
                {unboundLabels.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No unbound labels on this invoice. Every extracted label
                    matched a canonical field.
                  </p>
                ) : (
                  <ul className="min-w-0 space-y-1.5">
                    {unboundLabels.map(({ section_key, label, value }) => (
                      <UnboundLabelRow
                        key={`${section_key}:${label}`}
                        sourceSectionKey={section_key}
                        label={label}
                        value={value}
                        sectionOptions={sectionOptions}
                        takenFieldKeys={takenFieldKeys}
                        onAdd={addPendingField}
                      />
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <ConfigureFieldsFooter
              pending={pending}
              onPendingChange={onPendingChange}
              onApply={() => onOpenChange(false)}
              onCancel={() => onOpenChange(false)}
            />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Section block
// ---------------------------------------------------------------------------

interface SectionBlockProps {
  section: OrgSection;
  fields: DisplayField[];
  pendingFields: PendingField[];
  sectionOptions: { key: string; display_name: string }[];
  unboundLabels: { label: string; value: string }[];
  takenFieldKeys: ReadonlySet<string>;
  onAddPending: (draft: PendingField) => void;
  onEditPending: (updated: PendingField) => void;
  onRemovePending: (tempId: string) => void;
}

function SectionBlock({
  section,
  fields,
  pendingFields,
  sectionOptions,
  unboundLabels,
  takenFieldKeys,
  onAddPending,
  onEditPending,
  onRemovePending,
}: SectionBlockProps) {
  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {section.display_name}
        </h3>
        {section.is_system ? (
          <Badge variant="outline" className="h-4 px-1 py-0 text-[10px]">
            System
          </Badge>
        ) : null}
      </div>

      {fields.length === 0 && pendingFields.length === 0 ? (
        <p className="pl-2 text-xs text-muted-foreground">
          No fields in this section yet.
        </p>
      ) : (
        <ul className="space-y-1">
          {fields.map((f) => (
            <PersistedFieldRow
              key={f.id}
              display_name={f.display_name}
              field_key={f.field_key}
            />
          ))}
          {pendingFields.map((f) => (
            <PendingFieldRow
              key={f.tempId}
              field={f}
              sectionOptions={sectionOptions}
              unboundLabels={unboundLabels}
              takenFieldKeys={takenFieldKeys}
              onEdit={onEditPending}
              onRemove={() => onRemovePending(f.tempId)}
            />
          ))}
        </ul>
      )}

      <AddFieldInline
        section={{ key: section.key, display_name: section.display_name }}
        sectionOptions={sectionOptions}
        unboundLabels={unboundLabels}
        takenFieldKeys={takenFieldKeys}
        onAdd={onAddPending}
      />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Footer (scope + Cancel + Apply)
// ---------------------------------------------------------------------------

interface ConfigureFieldsFooterProps {
  pending: PendingConfig;
  onPendingChange: (next: PendingConfig) => void;
  onApply: () => void;
  onCancel: () => void;
}

function ConfigureFieldsFooter({
  pending,
  onPendingChange,
  onApply,
  onCancel,
}: ConfigureFieldsFooterProps) {
  const saveToOrg = pending.scope === "org";

  return (
    <div className="shrink-0 space-y-3 border-t bg-background px-6 py-4">
      <label className="flex items-start gap-2 text-xs">
        <Checkbox
          checked={saveToOrg}
          onCheckedChange={(v) =>
            onPendingChange({
              ...pending,
              scope: v ? "org" : "invoice",
            })
          }
        />
        <span>
          <span className="font-medium text-foreground">
            Save to organization
          </span>
          <span className="block text-muted-foreground">
            Value edits on existing fields always save to this invoice.
            This controls whether the new fields you&apos;re adding become
            available for future invoices.
          </span>
        </span>
      </label>

      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" onClick={onApply}>
          Apply
          {pending.fields.length > 0 ? ` (${pending.fields.length})` : ""}
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Unbound label row — quick-add affordance
// ---------------------------------------------------------------------------

interface UnboundLabelRowProps {
  /**
   * Where the label came from in the canonical extraction. Drives the
   * "(line item)" hint and pre-selects a sensible target section in the
   * Add menu (line item extras default to a line_item section if one
   * exists; otherwise the user picks).
   */
  sourceSectionKey: UnboundLabel["section_key"];
  label: string;
  value: string;
  sectionOptions: { key: string; display_name: string }[];
  takenFieldKeys: ReadonlySet<string>;
  onAdd: (draft: PendingField) => void;
}

function UnboundLabelRow({
  sourceSectionKey,
  label,
  value,
  sectionOptions,
  takenFieldKeys,
  onAdd,
}: UnboundLabelRowProps) {
  const handleAddToSection = (sectionKey: string) => {
    const section = sectionOptions.find((s) => s.key === sectionKey);
    onAdd({
      tempId: cryptoRandomId(),
      realId: null,
      section_key: sectionKey,
      field_key: slugifyLabel(label, takenFieldKeys),
      display_name: label.trim(),
      data_type: guessType(value),
      binding: { kind: "extracted", label, value },
    });
    toast.success(
      section
        ? `Added "${label}" to ${section.display_name}`
        : `Added "${label}"`,
    );
  };

  // Line item extras have one label across many rows but a different value per
  // row — surfacing a single "sample" is misleading. The user edits values
  // per-row in the line items grid itself; here we just expose the label.
  const isLineItem = sourceSectionKey === "line_item";

  return (
    <li className="flex min-w-0 items-start gap-2 rounded border border-border/60 bg-muted/30 px-3 py-2 text-sm">
      <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="min-w-0 break-words font-medium text-foreground">
          {label}
        </span>
        {isLineItem ? (
          <Badge
            variant="outline"
            className="h-4 shrink-0 px-1 py-0 text-[10px]"
          >
            line item
          </Badge>
        ) : (
          <span className="min-w-0 break-words text-muted-foreground">
            {value}
          </span>
        )}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="size-6 shrink-0 p-0 text-muted-foreground hover:text-foreground"
            aria-label={`Add ${label} to a section`}
          >
            <Plus className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <div className="px-2 py-1.5 text-xs text-muted-foreground">
            Add to section
          </div>
          <DropdownMenuSeparator />
          {sectionOptions.length === 0 ? (
            <DropdownMenuItem disabled className="text-xs">
              No sections — create one first
            </DropdownMenuItem>
          ) : (
            sectionOptions.map((s) => (
              <DropdownMenuItem
                key={s.key}
                onSelect={() => handleAddToSection(s.key)}
              >
                {s.display_name}
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Helpers (mirror configure-fields-add-field.tsx — kept inline so the sheet
// stays self-contained for the quick-add path)
// ---------------------------------------------------------------------------

/** Lightweight type guess: amounts start with $ or are pure numbers; dates
 *  look like YYYY-MM-DD or MM/DD/YYYY. Everything else is text. */
function guessType(value: string): DataType {
  const v = value.trim();
  if (/^-?\$?\d[\d,]*(\.\d+)?$/.test(v)) return "currency_amount";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v) || /^\d{2}\/\d{2}\/\d{4}$/.test(v))
    return "date";
  return "text";
}

function cryptoRandomId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tmp_${Math.random().toString(36).slice(2)}`;
}
