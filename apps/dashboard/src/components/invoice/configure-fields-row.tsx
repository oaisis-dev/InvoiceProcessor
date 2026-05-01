"use client";

/**
 * Phase 7 — one row in the Configure Fields sheet. Two shapes:
 *
 *   Persisted (from `org_canonical_fields`) — read-only. Shows display_name,
 *   field_key, data_type. No ✎ edit button (plan: editing a persisted field
 *   routes to /settings/data-model/fields, out of scope in Phase 7).
 *
 *   Pending (user just added in this session) — expand-to-edit. Shows a ×
 *   remove button and a ✎ edit button that flips the row into an inline
 *   form with label / data_type / section / binding controls.
 */

import { useId, useState } from "react";
import { Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

import type {
  DataType,
  PendingField,
} from "./configure-fields-types";
import { slugifyLabel } from "./configure-fields-utils";

// ---------------------------------------------------------------------------
// Shared row types
// ---------------------------------------------------------------------------

interface SectionOption {
  key: string;
  display_name: string;
}

interface UnboundLabel {
  /**
   * "header" — single-value extra from `details.extra_fields`; show the
   *            sample value alongside the label.
   * "line_item" — per-row extra (varies row-to-row); hide the sample. The
   *               actual values live on each line item row in the grid.
   * Optional for back-compat with callers that don't carry the source.
   */
  section_key?: "header" | "line_item";
  label: string;
  value: string;
}

const DATA_TYPE_OPTIONS: { value: DataType; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "number", label: "Number" },
  { value: "currency_amount", label: "Currency" },
  { value: "date", label: "Date" },
  { value: "boolean", label: "Yes / No" },
];

// ---------------------------------------------------------------------------
// Persisted row (read-only)
// ---------------------------------------------------------------------------

interface PersistedRowProps {
  display_name: string;
  field_key: string;
}

export function PersistedFieldRow({
  display_name,
  field_key,
}: PersistedRowProps) {
  // Phase 7 skipped the data_type badge for persisted rows (value_type_id
  // wasn't resolved end-to-end yet, and a hardcoded "TEXT" badge on every
  // row was misleading). Type resolution still lives on the admin Fields
  // page, not in this sheet — the per-invoice view just needs the label.
  //
  // Data-model cleanup follow-up: field_key removed from the visible row.
  // Ops reviewers shouldn't see the slug here; they can inspect it on the
  // admin Fields page if needed. Kept in the component props so the sheet's
  // key prop (`key={f.id}`) and future click-into-detail flows can reuse
  // the same shape without a type churn.
  void field_key;
  return (
    <li
      className="flex min-w-0 items-center justify-between rounded border border-border/60 bg-background px-3 py-2 text-sm"
      data-testid="persisted-field-row"
    >
      <div className="min-w-0 flex-1">
        <span className="block break-words font-medium text-foreground">
          {display_name}
        </span>
      </div>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Pending row (collapsed / expanded)
// ---------------------------------------------------------------------------

interface PendingRowProps {
  field: PendingField;
  sectionOptions: SectionOption[];
  unboundLabels: UnboundLabel[];
  /** Other pending + persisted keys — used to disambiguate auto-slug on rename. */
  takenFieldKeys: ReadonlySet<string>;
  onEdit: (updated: PendingField) => void;
  onRemove: () => void;
}

export function PendingFieldRow({
  field,
  sectionOptions,
  unboundLabels,
  takenFieldKeys,
  onEdit,
  onRemove,
}: PendingRowProps) {
  const [editing, setEditing] = useState(false);

  if (!editing) {
    return (
      <li
        className="flex min-w-0 items-start justify-between gap-2 rounded border border-amber-500/40 bg-amber-50/40 px-3 py-2 text-sm"
        data-testid="pending-field-row"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 break-words font-medium text-foreground">
            {field.display_name}
          </span>
          <span className="min-w-0 break-all text-xs text-muted-foreground">
            {field.field_key}
          </span>
          <Badge variant="outline" className="h-4 shrink-0 px-1 py-0 text-[10px]">
            Pending
          </Badge>
          {field.binding ? (
            <span className="min-w-0 break-words text-xs text-muted-foreground">
              ← &ldquo;{field.binding.label}&rdquo;
            </span>
          ) : (
            <span className="shrink-0 text-xs text-muted-foreground">
              manual entry
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Badge variant="outline" className="text-[10px] uppercase">
            {prettyType(field.data_type)}
          </Badge>
          <Button
            variant="ghost"
            size="sm"
            className="size-7 p-0"
            onClick={() => setEditing(true)}
            aria-label="Edit row"
          >
            <Pencil className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="size-7 p-0 text-destructive hover:bg-destructive/10"
            onClick={onRemove}
            aria-label="Remove row"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </li>
    );
  }

  return (
    <li className="rounded border border-amber-500/40 bg-amber-50/40 px-3 py-3 text-sm">
      <PendingFieldEditor
        initial={field}
        sectionOptions={sectionOptions}
        unboundLabels={unboundLabels}
        takenFieldKeys={takenFieldKeys}
        onSave={(updated) => {
          onEdit(updated);
          setEditing(false);
        }}
        onCancel={() => setEditing(false)}
      />
    </li>
  );
}

// ---------------------------------------------------------------------------
// Inline editor — shared between the new-field add form AND expand-to-edit
// ---------------------------------------------------------------------------

export interface PendingFieldEditorProps {
  initial: PendingField;
  sectionOptions: SectionOption[];
  unboundLabels: UnboundLabel[];
  takenFieldKeys: ReadonlySet<string>;
  onSave: (updated: PendingField) => void;
  onCancel: () => void;
  saveLabel?: string;
}

/**
 * The expand-to-edit form. Responsibilities:
 *   - let user edit label + data_type + section
 *   - let user choose binding: no binding / an extracted label / custom label
 *   - auto-regenerate field_key from label on blur if user hasn't overridden
 *   - validate: non-empty label, slug disambiguation against takenFieldKeys
 */
export function PendingFieldEditor({
  initial,
  sectionOptions,
  unboundLabels,
  takenFieldKeys,
  onSave,
  onCancel,
  saveLabel = "Save row",
}: PendingFieldEditorProps) {
  const [label, setLabel] = useState(initial.display_name);
  const [fieldKey, setFieldKey] = useState(initial.field_key);
  const [dataType, setDataType] = useState<DataType>(initial.data_type);
  const [sectionKey, setSectionKey] = useState(initial.section_key);
  const [binding, setBinding] = useState(initial.binding);

  // Unique per-editor IDs so concurrent editors (e.g. one expanded row +
  // an active "+ Add field" form) don't cross-wire their <label>/<input>
  // pairs through a shared id.
  const reactId = useId();
  const labelInputId = `${reactId}-label`;

  // Auto-slug the field_key from the label. Reviewers never see or edit the
  // slug directly — the Configure Fields sheet is a per-invoice surface for
  // ops, not admins. Admins who want to hand-author keys use the Fields
  // admin page at /settings/data-model/fields (editing the key is locked
  // there in v1 but create-mode accepts an override).
  //
  // Re-entering the editor on an already-staged pending field keeps the
  // existing key intact (initial.field_key is non-empty → the slug is
  // already set, onLabelBlur regenerates it if the user tweaks the label).
  const onLabelBlur = () => {
    const takenExcludingSelf = new Set(takenFieldKeys);
    if (initial.field_key) takenExcludingSelf.delete(initial.field_key);
    setFieldKey(slugifyLabel(label, takenExcludingSelf));
  };

  // Validation: non-empty label + key. Custom bindings must also carry a
  // non-empty label (picking "Custom…" and leaving the text field empty would
  // otherwise save a meaningless binding).
  const hasInvalidCustomBinding =
    binding?.kind === "custom" && binding.label.trim().length === 0;
  const isValid =
    label.trim().length > 0 &&
    fieldKey.trim().length > 0 &&
    !hasInvalidCustomBinding;

  return (
    <div className="space-y-3" data-testid="pending-field-editor">
      <div>
        <Label className="text-xs" htmlFor={labelInputId}>Label</Label>
        <Input
          id={labelInputId}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={onLabelBlur}
          placeholder="Driver Name"
          className="h-8"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="text-xs">Type</Label>
          <Select
            value={dataType}
            onValueChange={(v) => setDataType(v as DataType)}
          >
            <SelectTrigger className="h-8">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DATA_TYPE_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">Section</Label>
          <Select value={sectionKey} onValueChange={setSectionKey}>
            <SelectTrigger className="h-8">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sectionOptions.map((s) => (
                <SelectItem key={s.key} value={s.key}>
                  {s.display_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <BindingPicker
        value={binding}
        unboundLabels={unboundLabels}
        onChange={setBinding}
      />

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={!isValid}
          onClick={() =>
            onSave({
              ...initial,
              display_name: label.trim(),
              field_key: fieldKey.trim(),
              data_type: dataType,
              section_key: sectionKey,
              binding,
            })
          }
        >
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Binding picker — no binding / one of the extracted labels / custom
// ---------------------------------------------------------------------------

interface BindingPickerProps {
  value: PendingField["binding"];
  unboundLabels: UnboundLabel[];
  onChange: (v: PendingField["binding"]) => void;
}

function BindingPicker({ value, unboundLabels, onChange }: BindingPickerProps) {
  // A compound select: "none" | "custom" | `extracted:${label}` sentinel.
  const current =
    value === null
      ? "none"
      : value.kind === "custom"
        ? "custom"
        : `extracted:${value.label}`;

  const [customLabel, setCustomLabel] = useState(
    value?.kind === "custom" ? value.label : "",
  );

  return (
    <div>
      <Label className="text-xs">Binding</Label>
      <Select
        value={current}
        onValueChange={(next) => {
          if (next === "none") onChange(null);
          else if (next === "custom") {
            onChange({ kind: "custom", label: customLabel });
          } else if (next.startsWith("extracted:")) {
            const label = next.slice("extracted:".length);
            const match = unboundLabels.find((u) => u.label === label);
            if (match) {
              onChange({ kind: "extracted", label: match.label, value: match.value });
            }
          }
        }}
      >
        <SelectTrigger className="h-8">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">— No binding (manual entry)</SelectItem>
          {unboundLabels.length > 0 ? (
            <div className="px-2 py-1 text-[10px] uppercase text-muted-foreground">
              Unbound on this invoice
            </div>
          ) : null}
          {unboundLabels.map((u) => (
            <SelectItem key={u.label} value={`extracted:${u.label}`}>
              <span className="font-medium">{u.label}</span>
              {u.section_key === "line_item" ? (
                <span className="ml-2 text-[10px] uppercase text-muted-foreground">
                  line item
                </span>
              ) : (
                <span className="ml-2 text-xs text-muted-foreground">
                  {u.value}
                </span>
              )}
            </SelectItem>
          ))}
          <SelectItem value="custom">Custom label…</SelectItem>
        </SelectContent>
      </Select>

      {value?.kind === "custom" ? (
        <Input
          className="mt-2 h-8"
          placeholder="Label as printed on the PDF"
          value={customLabel}
          onChange={(e) => {
            setCustomLabel(e.target.value);
            onChange({ kind: "custom", label: e.target.value });
          }}
        />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function prettyType(t: string): string {
  if (t === "currency_amount") return "Currency";
  if (t === "string") return "Text";
  return t.charAt(0).toUpperCase() + t.slice(1);
}
