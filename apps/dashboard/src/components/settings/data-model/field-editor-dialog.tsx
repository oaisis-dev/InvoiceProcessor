"use client";

/**
 * Data-model cleanup Phase 3 — Add/Edit dialog for org canonical fields.
 *
 * Create mode fills label, key (auto-slug from label, overridable), type,
 * section. Edit mode pre-fills from the selected field and locks field_key
 * (would orphan `normalized_document.details[field_key]` across existing
 * invoices — a v1-hard rule; post-v1 may add a rename-with-migration flow).
 *
 * Type comes from canonical_value_types (seeded reference data) — fetched
 * once per dialog open via the same endpoint `persistAll()` uses.
 * Section comes from /api/settings/data-model/sections so custom sections
 * (Phase 5c) appear alongside system ones.
 */

import { useEffect, useState, useId } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";

export interface EditableField {
  id: string;
  section_type: string;
  field_key: string;
  display_name: string;
  value_type_id: string;
  is_required?: boolean;
  show_in_review?: boolean;
  show_in_export?: boolean;
}

interface ValueType {
  id: string;
  code: string;
}

interface Section {
  id: string;
  key: string;
  display_name: string;
  is_system: boolean;
}

export function FieldEditorDialog({
  open,
  onOpenChange,
  editing,
  createDefaults,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When present, dialog opens in edit mode. Null = create mode. */
  editing: EditableField | null;
  /** Optional seed for create mode (e.g. section comes from the "+ Add field"
   *  button on a specific section's card). Ignored in edit mode. */
  createDefaults?: { section_type?: string };
  onSaved: () => void;
}) {
  const labelInputId = useId();
  const keyInputId = useId();
  const typeInputId = useId();
  const sectionInputId = useId();

  const [displayName, setDisplayName] = useState("");
  const [fieldKey, setFieldKey] = useState("");
  const [valueTypeId, setValueTypeId] = useState("");
  const [sectionType, setSectionType] = useState("");
  const [showInReview, setShowInReview] = useState(true);
  const [showInExport, setShowInExport] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [valueTypes, setValueTypes] = useState<ValueType[]>([]);
  const [sections, setSections] = useState<Section[]>([]);

  // Reset form + fetch reference data on open.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const [vtRes, secRes] = await Promise.all([
          fetch("/api/settings/data-model/value-types"),
          fetch("/api/settings/data-model/sections"),
        ]);
        const vtRows = vtRes.ok ? ((await vtRes.json()) as ValueType[]) : [];
        const secRows = secRes.ok ? ((await secRes.json()) as Section[]) : [];
        if (cancelled) return;
        setValueTypes(vtRows);
        setSections(secRows);
        if (editing) {
          setDisplayName(editing.display_name);
          setFieldKey(editing.field_key);
          setValueTypeId(editing.value_type_id);
          setSectionType(editing.section_type);
          setShowInReview(editing.show_in_review ?? true);
          setShowInExport(editing.show_in_export ?? true);
        } else {
          setDisplayName("");
          setFieldKey("");
          // Default to "string" (code maps to UI "text") and header section.
          const defaultVt = vtRows.find((v) => v.code === "string");
          setValueTypeId(defaultVt?.id ?? vtRows[0]?.id ?? "");
          const seed =
            createDefaults?.section_type ??
            secRows.find((s) => s.key === "header")?.key ??
            secRows[0]?.key ??
            "header";
          setSectionType(seed);
          setShowInReview(true);
          setShowInExport(true);
        }
      } catch {
        // Dialog will render with empty selects; user sees a validation
        // error on submit rather than a silent crash.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, editing, createDefaults]);

  // Auto-slug field_key from display_name while the user is creating a
  // field AND hasn't manually edited the key yet. Edit-mode locks key.
  function onDisplayNameChange(val: string) {
    setDisplayName(val);
    if (!editing) {
      const autoSlug = val
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      // Only auto-update if the user hasn't diverged from the previous auto.
      // Cheap check: if fieldKey is empty or matches the slug of the prior
      // displayName, adopt the new slug.
      setFieldKey((prev) => {
        const priorAuto = displayName
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "");
        if (!prev || prev === priorAuto) return autoSlug;
        return prev;
      });
    }
  }

  async function handleSubmit() {
    if (!displayName.trim()) {
      toast.error("Label is required");
      return;
    }
    if (!fieldKey.trim()) {
      toast.error("Key is required");
      return;
    }
    if (!valueTypeId) {
      toast.error("Type is required");
      return;
    }
    if (!sectionType) {
      toast.error("Section is required");
      return;
    }

    setIsSubmitting(true);
    try {
      if (editing) {
        // Edit: PUT only the editable fields. field_key and value_type_id
        // are locked in v1 because changing them would orphan existing
        // invoice data stored under the old field_key.
        const res = await fetch(
          `/api/settings/data-model/fields/${editing.id}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              display_name: displayName.trim(),
              section_type: sectionType,
              show_in_review: showInReview,
              show_in_export: showInExport,
            }),
          },
        );
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(err?.error ?? `Update failed (${res.status})`);
        }
        toast.success(`Updated "${displayName.trim()}"`);
      } else {
        // Create
        const res = await fetch(`/api/settings/data-model/fields`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            section_type: sectionType,
            field_key: fieldKey.trim(),
            display_name: displayName.trim(),
            value_type_id: valueTypeId,
            show_in_review: showInReview,
            show_in_export: showInExport,
          }),
        });
        if (res.status === 409) {
          const err = await res.json().catch(() => null);
          toast.error(
            err?.error === "field_key_conflict"
              ? `A field with key "${fieldKey.trim()}" already exists in "${err.existing_section_type}"`
              : `Conflict (${res.status})`,
          );
          setIsSubmitting(false);
          return;
        }
        if (res.status === 400) {
          const err = await res.json().catch(() => null);
          toast.error(err?.message ?? "Invalid field");
          setIsSubmitting(false);
          return;
        }
        if (!res.ok) {
          throw new Error(`Create failed (${res.status})`);
        }
        toast.success(`Added "${displayName.trim()}"`);
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? "Edit field" : "Add custom field"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Edit this custom field's display name, section, and visibility. The key and type are locked to protect existing invoice data."
              : "Add a new canonical field for your organization. Shared across every invoice."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="grid gap-1.5">
            <Label htmlFor={labelInputId}>Label</Label>
            <Input
              id={labelInputId}
              value={displayName}
              onChange={(e) => onDisplayNameChange(e.target.value)}
              placeholder="Driver Name"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={keyInputId}>Key</Label>
            <Input
              id={keyInputId}
              value={fieldKey}
              onChange={(e) => setFieldKey(e.target.value)}
              placeholder="driver_name"
              disabled={!!editing}
              className="font-mono text-xs"
            />
            {editing && (
              <p className="text-[10px] text-[var(--text-secondary)]">
                Key cannot change — existing invoices store data under it.
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor={typeInputId}>Type</Label>
              <Select
                value={valueTypeId}
                onValueChange={setValueTypeId}
                disabled={!!editing}
              >
                <SelectTrigger id={typeInputId}>
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  {valueTypes.map((vt) => (
                    <SelectItem key={vt.id} value={vt.id}>
                      {formatValueTypeCode(vt.code)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={sectionInputId}>Section</Label>
              <Select value={sectionType} onValueChange={setSectionType}>
                <SelectTrigger id={sectionInputId}>
                  <SelectValue placeholder="Select section" />
                </SelectTrigger>
                <SelectContent>
                  {sections.map((s) => (
                    <SelectItem key={s.id} value={s.key}>
                      {s.display_name}
                      {s.is_system ? " (System)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-[var(--dashboard-hairline)]/60">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox
                checked={showInReview}
                onCheckedChange={(v) => setShowInReview(v === true)}
              />
              Show on the review form
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox
                checked={showInExport}
                onCheckedChange={(v) => setShowInExport(v === true)}
              />
              Include in exports
            </label>
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="mr-2 size-4 animate-spin" />}
            {editing ? "Save" : "Add field"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** "string" reads as "Text" in the UI — matches the Phase 10 alias. */
function formatValueTypeCode(code: string): string {
  if (code === "string") return "Text";
  if (code === "currency_amount") return "Currency";
  // Title-case everything else.
  return code
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
