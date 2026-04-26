"use client";

/**
 * Data-model cleanup Phase 5 — Create/Edit dialog for org_term_mappings.
 *
 * A mapping is a single line telling the LLM: "when you see this PDF label,
 * extract it under this canonical field." Two user-facing fields: the label
 * (`match_value`, free text from the PDF) and the canonical field to bind to.
 * `section_type` is derived from the chosen field — a field has exactly one
 * section, so the mapping inherits it and the dialog doesn't ask again.
 *
 * `match_mode` is always "normalized_exact" — same as Phase 9's persistAll
 * path that creates mappings from the Configure Fields sheet. The FieldMapper
 * UI for match_mode / priority / is_ignored / cast_options stays deferred.
 */

import { useEffect, useId, useMemo, useState } from "react";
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

export interface EditableMapping {
  id: string;
  match_value: string;
  canonical_field_id: string;
}

interface CanonicalField {
  id: string;
  field_key: string;
  display_name: string;
  section_type: string;
}

interface Section {
  key: string;
  display_name: string;
}

export function MappingEditorDialog({
  open,
  onOpenChange,
  editing,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: EditableMapping | null;
  onSaved: () => void;
}) {
  const labelId = useId();
  const fieldId = useId();

  const [matchValue, setMatchValue] = useState("");
  const [canonicalFieldId, setCanonicalFieldId] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fields, setFields] = useState<CanonicalField[]>([]);
  const [sections, setSections] = useState<Section[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const [fieldRes, secRes] = await Promise.all([
          fetch("/api/settings/data-model/fields"),
          fetch("/api/settings/data-model/sections"),
        ]);
        const fieldRows = fieldRes.ok
          ? ((await fieldRes.json()) as CanonicalField[])
          : [];
        const secRows = secRes.ok ? ((await secRes.json()) as Section[]) : [];
        if (cancelled) return;
        setFields(fieldRows);
        setSections(secRows);
        if (editing) {
          setMatchValue(editing.match_value);
          setCanonicalFieldId(editing.canonical_field_id);
        } else {
          setMatchValue("");
          setCanonicalFieldId(fieldRows[0]?.id ?? "");
        }
      } catch {
        // empty fields list — user sees validation error on submit
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, editing]);

  // Resolve raw section_type keys to their display_name for the field
  // dropdown. Falls back to a title-cased version of the key if the section
  // row isn't in the API response.
  const sectionDisplayByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sections) map.set(s.key, s.display_name);
    return map;
  }, [sections]);

  function sectionLabel(key: string): string {
    return sectionDisplayByKey.get(key) ?? toTitleCase(key);
  }

  // Section is computed from the selected field. No separate picker.
  const selectedField = useMemo(
    () => fields.find((f) => f.id === canonicalFieldId),
    [fields, canonicalFieldId],
  );

  async function handleSubmit() {
    if (!matchValue.trim()) {
      toast.error("PDF label is required");
      return;
    }
    if (!canonicalFieldId || !selectedField) {
      toast.error("Canonical field is required");
      return;
    }

    setIsSubmitting(true);
    try {
      if (editing) {
        const res = await fetch(
          `/api/settings/data-model/mappings/${editing.id}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              match_value: matchValue.trim(),
              canonical_field_id: canonicalFieldId,
              section_type: selectedField.section_type,
            }),
          },
        );
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(err?.error ?? `Update failed (${res.status})`);
        }
        toast.success(`Updated mapping for "${matchValue.trim()}"`);
      } else {
        const res = await fetch(`/api/settings/data-model/mappings`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            match_value: matchValue.trim(),
            canonical_field_id: canonicalFieldId,
            section_type: selectedField.section_type,
            match_mode: "normalized_exact",
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(err?.error ?? `Create failed (${res.status})`);
        }
        toast.success(`Added mapping for "${matchValue.trim()}"`);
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
          <DialogTitle>
            {editing ? "Edit mapping" : "Add mapping"}
          </DialogTitle>
          <DialogDescription>
            Tell the extractor that a specific PDF label should populate one
            of your canonical fields. Takes effect on the next upload.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="grid gap-1.5">
            <Label htmlFor={labelId}>PDF label</Label>
            <Input
              id={labelId}
              value={matchValue}
              onChange={(e) => setMatchValue(e.target.value)}
              placeholder="Driver Name"
            />
            <p className="text-[10px] text-[var(--text-secondary)]">
              The text the LLM should match (case-insensitive, trimmed).
            </p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={fieldId}>Canonical field</Label>
            <Select
              value={canonicalFieldId}
              onValueChange={setCanonicalFieldId}
            >
              <SelectTrigger id={fieldId}>
                <SelectValue placeholder="Select field" />
              </SelectTrigger>
              <SelectContent>
                {fields.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.display_name}{" "}
                    <span className="text-[var(--text-secondary)] text-xs">
                      ({sectionLabel(f.section_type)})
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
            {editing ? "Save" : "Add mapping"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function toTitleCase(s: string): string {
  return s
    .split(/[_\s]+/)
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ""))
    .join(" ");
}
