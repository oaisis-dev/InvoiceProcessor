"use client";

/**
 * Data-model cleanup Phase 4 — Create/Edit dialog for org_sections.
 *
 * Create mode: display name + auto-slugged key (user-overridable).
 * Edit mode: display name only (key is the DB primary identifier used by
 * canonical fields to resolve their section_type; renaming it would require
 * rewriting every field row — out of v1 scope).
 */

import { useEffect, useId, useState } from "react";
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

export interface EditableSection {
  id: string;
  key: string;
  display_name: string;
}

export function SectionEditorDialog({
  open,
  onOpenChange,
  editing,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = create mode. */
  editing: EditableSection | null;
  onSaved: () => void;
}) {
  const nameId = useId();
  const keyId = useId();

  const [displayName, setDisplayName] = useState("");
  const [sectionKey, setSectionKey] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setDisplayName(editing.display_name);
      setSectionKey(editing.key);
    } else {
      setDisplayName("");
      setSectionKey("");
    }
  }, [open, editing]);

  function onDisplayNameChange(val: string) {
    setDisplayName(val);
    if (!editing) {
      const autoSlug = val
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      const priorAuto = displayName
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      setSectionKey((prev) =>
        !prev || prev === priorAuto ? autoSlug : prev,
      );
    }
  }

  async function handleSubmit() {
    if (!displayName.trim()) {
      toast.error("Display name is required");
      return;
    }
    if (!editing && !sectionKey.trim()) {
      toast.error("Key is required");
      return;
    }

    setIsSubmitting(true);
    try {
      if (editing) {
        const res = await fetch(
          `/api/settings/data-model/sections/${editing.id}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ display_name: displayName.trim() }),
          },
        );
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(err?.error ?? `Update failed (${res.status})`);
        }
        toast.success(`Renamed to "${displayName.trim()}"`);
      } else {
        const res = await fetch(`/api/settings/data-model/sections`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            key: sectionKey.trim(),
            display_name: displayName.trim(),
          }),
        });
        if (res.status === 409) {
          const err = await res.json().catch(() => null);
          toast.error(
            err?.error === "section_key_conflict"
              ? `A section with key "${sectionKey.trim()}" already exists`
              : `Conflict (${res.status})`,
          );
          setIsSubmitting(false);
          return;
        }
        if (!res.ok) {
          throw new Error(`Create failed (${res.status})`);
        }
        toast.success(`Created "${displayName.trim()}"`);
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
            {editing ? "Rename section" : "Create custom section"}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? "Sections group canonical fields in the review form. Only the display name can change — the key stays locked so existing field rows keep referencing it."
              : "Custom sections appear alongside the built-in Header / Summary / Line Items in the review form."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="grid gap-1.5">
            <Label htmlFor={nameId}>Display name</Label>
            <Input
              id={nameId}
              value={displayName}
              onChange={(e) => onDisplayNameChange(e.target.value)}
              placeholder="Delivery"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={keyId}>Key</Label>
            <Input
              id={keyId}
              value={sectionKey}
              onChange={(e) => setSectionKey(e.target.value)}
              placeholder="delivery"
              disabled={!!editing}
              className="font-mono text-xs"
            />
            {editing && (
              <p className="text-[10px] text-[var(--text-secondary)]">
                Key cannot change — canonical fields reference it.
              </p>
            )}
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
            {editing ? "Save" : "Create section"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
