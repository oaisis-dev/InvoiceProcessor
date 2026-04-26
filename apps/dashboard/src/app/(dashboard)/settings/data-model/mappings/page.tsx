"use client";

/**
 * Data-model cleanup, Mappings page.
 *
 * Phase 2 stripped the FieldMapper columns (match_mode, priority, is_ignored,
 * cast_options, vendor_name_pattern) — none of them run in v1. Phase 5 made
 * the page writable: Add / Edit / Delete on org term mappings.
 *
 * A term mapping is just: "when the LLM sees this PDF label, populate this
 * canonical field in this section". That's all the v1 pipeline needs; the
 * deferred FieldMapper knobs stay schema-only.
 *
 * Category Rules was dropped from this page per the cleanup plan —
 * classification is deferred and Categories is hidden from the nav, so a
 * non-functional Category Rules box would mislead admins.
 */

import { useEffect, useMemo, useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  MappingEditorDialog,
  type EditableMapping,
} from "@/components/settings/data-model/mapping-editor-dialog";

type Mapping = {
  id: string;
  canonical_field_id: string;
  section_type: string;
  match_value: string;
};

type CanonicalField = {
  id: string;
  field_key: string;
  display_name: string;
  section_type: string;
};

type Section = {
  key: string;
  display_name: string;
};

export default function MappingsPage() {
  const [mappings, setMappings] = useState<Mapping[]>([]);
  const [fields, setFields] = useState<CanonicalField[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<EditableMapping | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setError(null);
      const [mapRes, fieldRes, secRes] = await Promise.all([
        fetch("/api/settings/data-model/mappings"),
        fetch("/api/settings/data-model/fields"),
        fetch("/api/settings/data-model/sections"),
      ]);
      if (!mapRes.ok || !fieldRes.ok) {
        setError("Failed to load mappings. Please try again.");
        return;
      }
      setMappings(await mapRes.json());
      setFields(await fieldRes.json());
      if (secRes.ok) setSections(await secRes.json());
    } catch {
      setError("Failed to connect to the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const fieldById = useMemo(() => {
    const map = new Map<string, CanonicalField>();
    for (const f of fields) map.set(f.id, f);
    return map;
  }, [fields]);

  // Resolve section_type (raw key) → display_name so the grid doesn't
  // expose lowercased backend keys like "header" / "line_item" to end users.
  // Falls back to a title-cased version of the key if the section row isn't
  // in the response (orphaned mapping, stale data, etc.).
  const sectionDisplayByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sections) map.set(s.key, s.display_name);
    return map;
  }, [sections]);

  function renderSection(key: string): string {
    return sectionDisplayByKey.get(key) ?? toTitleCase(key);
  }

  function openAdd() {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEdit(m: Mapping) {
    setEditing({
      id: m.id,
      match_value: m.match_value,
      canonical_field_id: m.canonical_field_id,
    });
    setDialogOpen(true);
  }

  async function handleDelete(m: Mapping) {
    const field = fieldById.get(m.canonical_field_id);
    const fieldLabel = field?.display_name ?? "(orphaned)";
    const confirmed = window.confirm(
      `Delete mapping "${m.match_value}" → ${fieldLabel}?\n\n` +
        "The LLM will stop treating this PDF label as a hint for that field on future uploads.",
    );
    if (!confirmed) return;
    try {
      const res = await fetch(`/api/settings/data-model/mappings/${m.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error ?? `Delete failed (${res.status})`);
      }
      toast.success(`Deleted mapping for "${m.match_value}"`);
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  }

  if (loading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-10 rounded-md bg-muted/50 animate-pulse" />
        ))}
      </div>
    );
  }

  if (error) {
    return <div className="text-sm text-red-600">{error}</div>;
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-border overflow-hidden">
        <div className="px-4 py-3 border-b border-border bg-muted/30">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-medium">Term Mappings</h3>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                Aliases the LLM matches to your canonical fields during
                extraction. Changes take effect on the next upload.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={openAdd}
              disabled={fields.length === 0}
              title={
                fields.length === 0
                  ? "Add a canonical field first on the Fields tab"
                  : "Add mapping"
              }
            >
              <Plus className="size-4 mr-1" /> Add Mapping
            </Button>
          </div>
        </div>
        <div className="p-0">
          {mappings.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)] py-4 text-center">
              No term mappings yet. Add one above, or create them while
              reviewing an invoice via the Configure Fields sheet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>PDF label</TableHead>
                  <TableHead>Canonical field</TableHead>
                  <TableHead>Section</TableHead>
                  <TableHead className="w-20 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {mappings.map((m) => {
                  const field = fieldById.get(m.canonical_field_id);
                  return (
                    <TableRow key={m.id}>
                      <TableCell className="font-mono text-xs">
                        {m.match_value}
                      </TableCell>
                      <TableCell className="text-sm">
                        {field ? (
                          field.display_name
                        ) : (
                          <span className="text-amber-600 text-xs">
                            (orphaned — field deleted)
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        {renderSection(m.section_type)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => openEdit(m)}
                            title="Edit"
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 hover:text-destructive"
                            onClick={() => handleDelete(m)}
                            title="Delete"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>
      </div>

      <MappingEditorDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        onSaved={fetchData}
      />
    </div>
  );
}

function toTitleCase(s: string): string {
  return s
    .split(/[_\s]+/)
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ""))
    .join(" ");
}
