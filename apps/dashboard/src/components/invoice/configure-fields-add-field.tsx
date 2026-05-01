"use client";

/**
 * Phase 7 — per-section "+ Add field to <section>" inline affordance.
 *
 * Collapsed state: a ghost button.
 * Expanded state: mode toggle (Bind from extracted | New field) + the shared
 * PendingFieldEditor from configure-fields-row.tsx.
 *
 * Bind mode pre-selects the first unbound label as the binding; switching to
 * New field clears binding. Saving calls `onAdd` with a fresh PendingField
 * carrying a client-side tempId, which the sheet inserts into pendingFields.
 */

import { useId, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import {
  PendingFieldEditor,
} from "./configure-fields-row";
import type {
  DataType,
  PendingField,
} from "./configure-fields-types";
import { slugifyLabel } from "./configure-fields-utils";

interface SectionOption {
  key: string;
  display_name: string;
}

interface UnboundLabel {
  /**
   * "header" entries carry a meaningful sample value; "line_item" entries
   *  vary per row, so the picker shows a "line item" tag in place of the
   *  sample. Optional for legacy callers.
   */
  section_key?: "header" | "line_item";
  label: string;
  value: string;
}

interface AddFieldInlineProps {
  section: SectionOption;
  sectionOptions: SectionOption[];
  unboundLabels: UnboundLabel[];
  takenFieldKeys: ReadonlySet<string>;
  onAdd: (draft: PendingField) => void;
}

type Mode = "bind" | "new";

export function AddFieldInline({
  section,
  sectionOptions,
  unboundLabels,
  takenFieldKeys,
  onAdd,
}: AddFieldInlineProps) {
  const [expanded, setExpanded] = useState(false);
  const [mode, setMode] = useState<Mode>(
    unboundLabels.length > 0 ? "bind" : "new",
  );
  const idPrefix = useId();

  const initialDraft = useMemo<PendingField>(() => {
    if (mode === "bind" && unboundLabels.length > 0) {
      const pick = unboundLabels[0]!;
      const slug = slugifyLabel(pick.label, takenFieldKeys);
      return {
        tempId: cryptoRandomId(),
        realId: null,
        section_key: section.key,
        field_key: slug,
        display_name: prettyLabel(pick.label),
        data_type: guessType(pick.value),
        binding: { kind: "extracted", label: pick.label, value: pick.value },
      };
    }
    return {
      tempId: cryptoRandomId(),
      realId: null,
      section_key: section.key,
      field_key: "",
      display_name: "",
      data_type: "text",
      binding: null,
    };
  }, [mode, unboundLabels, takenFieldKeys, section.key]);

  if (!expanded) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="mt-1 w-full justify-start text-xs text-muted-foreground hover:text-primary"
        onClick={() => setExpanded(true)}
      >
        <Plus className="size-3" />
        Add field to {section.display_name}
      </Button>
    );
  }

  return (
    <div className="mt-1 rounded border border-dashed border-border px-3 py-3">
      <div
        className="mb-3 flex items-center gap-2 text-xs"
        role="radiogroup"
        aria-label="Add field mode"
      >
        <ModeChip
          label="Bind from extracted"
          checked={mode === "bind"}
          disabled={unboundLabels.length === 0}
          onClick={() => setMode("bind")}
          idPrefix={idPrefix}
        />
        <ModeChip
          label="New field"
          checked={mode === "new"}
          onClick={() => setMode("new")}
          idPrefix={idPrefix}
        />
      </div>

      <PendingFieldEditor
        key={`${mode}-${initialDraft.tempId}`}
        initial={initialDraft}
        sectionOptions={sectionOptions}
        unboundLabels={unboundLabels}
        takenFieldKeys={takenFieldKeys}
        onSave={(saved) => {
          onAdd(saved);
          setExpanded(false);
        }}
        onCancel={() => setExpanded(false)}
        saveLabel="Add field"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function ModeChip({
  label,
  checked,
  disabled,
  onClick,
  idPrefix,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onClick: () => void;
  idPrefix: string;
}) {
  const id = `${idPrefix}-${label.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <button
      id={id}
      type="button"
      role="radio"
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded border px-2 py-0.5 transition",
        checked
          ? "border-primary bg-primary/10 text-foreground"
          : "border-border/60 text-muted-foreground hover:text-foreground",
        disabled && "opacity-50 cursor-not-allowed",
      )}
    >
      {label}
    </button>
  );
}

function prettyLabel(raw: string): string {
  // Conservative guess — keep the PDF's casing; "P.O. #" stays "P.O. #".
  return raw.trim();
}

/** Lightweight heuristic: amounts start with $ or are pure numbers; dates
 *  look like YYYY-MM-DD or MM/DD/YYYY. Everything else is text. Phase 8 will
 *  let the user override in the editor, so a bad guess is never permanent. */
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
