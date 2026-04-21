"use client";

/**
 * Data-model cleanup Phase 3 — Fields page with Add/Edit/Delete on org-custom
 * rows. System rows stay inherited read-only (source of truth = system seed
 * tables, managed by Anthropic). Sections are grouped dynamically from the
 * first-class org_sections table (Phase 5c) so custom sections appear
 * alongside the system trio (header / summary / line_item).
 */

import { useEffect, useMemo, useState, useCallback } from "react";
import { GlassCard, GlassCardContent, GlassCardHeader } from "@/components/ui/glass-card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Plus, Eye, EyeOff, FileOutput, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  FieldEditorDialog,
  type EditableField,
} from "@/components/settings/data-model/field-editor-dialog";

type Field = {
  id: string;
  section_type: string;
  field_key: string;
  display_name: string;
  value_type_id: string;
  source_system_field_id?: string | null;
  is_required: boolean;
  show_in_review: boolean;
  show_in_export: boolean;
  sort_order: number;
  is_active: boolean;
};

type SystemField = {
  id: string;
  section_type: string;
  field_key: string;
  display_name: string;
  value_type_id: string;
  is_active: boolean;
};

type Section = {
  id: string;
  key: string;
  display_name: string;
  sort_order: number;
  is_system: boolean;
  is_active: boolean;
};

type ValueType = { id: string; code: string };

export default function FieldsPage() {
  const [orgFields, setOrgFields] = useState<Field[]>([]);
  const [systemFields, setSystemFields] = useState<SystemField[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [valueTypes, setValueTypes] = useState<ValueType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<EditableField | null>(null);
  const [prefillSection, setPrefillSection] = useState<string | null>(null);

  const fetchFields = useCallback(async () => {
    try {
      setError(null);
      const [orgRes, sysRes, secRes, vtRes] = await Promise.all([
        fetch("/api/settings/data-model/fields"),
        fetch("/api/settings/data-model/fields/system"),
        fetch("/api/settings/data-model/sections"),
        fetch("/api/settings/data-model/value-types"),
      ]);
      if (orgRes.ok) setOrgFields(await orgRes.json());
      if (sysRes.ok) setSystemFields(await sysRes.json());
      if (secRes.ok) setSections(await secRes.json());
      if (vtRes.ok) setValueTypes(await vtRes.json());
      if (!orgRes.ok && !sysRes.ok) {
        setError("Failed to load fields. Please try again.");
      }
    } catch {
      setError("Failed to connect to the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchFields();
  }, [fetchFields]);

  // Resolve value_type_id UUID → human-readable label.
  const valueTypeLabel = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of valueTypes) {
      map.set(v.id, formatValueTypeCode(v.code));
    }
    return map;
  }, [valueTypes]);

  function openAdd(sectionKey?: string) {
    setEditing(null);
    setPrefillSection(sectionKey ?? null);
    setDialogOpen(true);
  }

  function openEdit(field: Field) {
    setEditing({
      id: field.id,
      section_type: field.section_type,
      field_key: field.field_key,
      display_name: field.display_name,
      value_type_id: field.value_type_id,
      is_required: field.is_required,
      show_in_review: field.show_in_review,
      show_in_export: field.show_in_export,
    });
    setDialogOpen(true);
  }

  async function handleDelete(field: Field) {
    const confirmed = window.confirm(
      `Delete "${field.display_name}"?\n\nExisting invoices that store a value under "${field.field_key}" will keep that value in their JSONB payload, but the field will no longer render in the review form or exports.`,
    );
    if (!confirmed) return;
    try {
      const res = await fetch(
        `/api/settings/data-model/fields/${field.id}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error ?? `Delete failed (${res.status})`);
      }
      toast.success(`Deleted "${field.display_name}"`);
      fetchFields();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  }

  if (loading) {
    return (
      <div className="text-sm text-[var(--text-secondary)]">
        Loading fields...
      </div>
    );
  }

  if (error) {
    return <div className="text-sm text-red-600">{error}</div>;
  }

  // Compose the sections to render: merge what's in org_sections with any
  // section_type present in system / org fields (defensive — if a field
  // somehow references a section not in org_sections, still render it).
  const sectionKeysFromFields = new Set([
    ...systemFields.map((f) => f.section_type),
    ...orgFields.map((f) => f.section_type),
  ]);
  const renderedSections = sections
    .filter((s) => s.is_active)
    .concat(
      [...sectionKeysFromFields]
        .filter((k) => !sections.some((s) => s.key === k))
        .map(
          (k) =>
            ({
              id: `orphan-${k}`,
              key: k,
              display_name: k,
              sort_order: 9999,
              is_system: false,
              is_active: true,
            }) as Section,
        ),
    )
    .sort((a, b) => a.sort_order - b.sort_order);

  const orgFieldKeys = new Set(orgFields.map((f) => f.field_key));

  return (
    <div className="space-y-6">
      {renderedSections.map((section) => {
        const sectionOrgFields = orgFields.filter(
          (f) => f.section_type === section.key,
        );
        const sectionSysFields = systemFields.filter(
          (f) =>
            f.section_type === section.key && !orgFieldKeys.has(f.field_key),
        );

        if (sectionOrgFields.length === 0 && sectionSysFields.length === 0) {
          return null;
        }

        return (
          <GlassCard key={section.key}>
            <GlassCardHeader>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-medium">
                  {toTitleCase(section.display_name)} Fields
                </h3>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openAdd(section.key)}
                >
                  <Plus className="size-4 mr-1" /> Add Field
                </Button>
              </div>
            </GlassCardHeader>
            <GlassCardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Field Key</TableHead>
                    <TableHead>Display Name</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-center">Review</TableHead>
                    <TableHead className="text-center">Export</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead className="w-20 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sectionSysFields.map((f) => (
                    <TableRow
                      key={f.id}
                      className="text-[var(--text-secondary)]"
                    >
                      <TableCell className="font-mono text-xs">
                        {f.field_key}
                      </TableCell>
                      <TableCell>{f.display_name}</TableCell>
                      <TableCell className="text-xs">
                        {valueTypeLabel.get(f.value_type_id) ?? "—"}
                      </TableCell>
                      <TableCell className="text-center">
                        <Eye className="size-4 mx-auto text-[var(--text-secondary)]/50" />
                      </TableCell>
                      <TableCell className="text-center">
                        <FileOutput className="size-4 mx-auto text-[var(--text-secondary)]/50" />
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">System</Badge>
                      </TableCell>
                      <TableCell className="text-right text-[10px] text-[var(--text-secondary)]">
                        inherited
                      </TableCell>
                    </TableRow>
                  ))}
                  {sectionOrgFields.map((f) => (
                    <TableRow key={f.id}>
                      <TableCell className="font-mono text-xs">
                        {f.field_key}
                      </TableCell>
                      <TableCell>{f.display_name}</TableCell>
                      <TableCell className="text-xs">
                        {valueTypeLabel.get(f.value_type_id) ?? "—"}
                      </TableCell>
                      <TableCell className="text-center">
                        {f.show_in_review ? (
                          <Eye className="size-4 mx-auto text-green-600" />
                        ) : (
                          <EyeOff className="size-4 mx-auto text-[var(--text-secondary)]/50" />
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        {f.show_in_export ? (
                          <FileOutput className="size-4 mx-auto text-green-600" />
                        ) : (
                          <FileOutput className="size-4 mx-auto text-[var(--text-secondary)]/50" />
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            f.source_system_field_id ? "secondary" : "default"
                          }
                        >
                          {f.source_system_field_id ? "Customized" : "Custom"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => openEdit(f)}
                            title={`Edit ${f.display_name}`}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 hover:text-destructive"
                            onClick={() => handleDelete(f)}
                            title={`Delete ${f.display_name}`}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </GlassCardContent>
          </GlassCard>
        );
      })}

      <p className="text-xs text-[var(--text-secondary)] italic">
        Per-invoice bindings happen in the Configure Fields sheet on the
        review page. This page controls org-wide defaults.
      </p>

      <FieldEditorDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setPrefillSection(null);
        }}
        editing={editing}
        createDefaults={
          prefillSection ? { section_type: prefillSection } : undefined
        }
        onSaved={fetchFields}
      />
    </div>
  );
}

function formatValueTypeCode(code: string): string {
  if (code === "string") return "Text";
  if (code === "currency_amount") return "Currency";
  return code
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * Section keys land as "header", "line_item" etc. Their display_name is
 * authored by org admins (via Sections tab) so we use whatever they typed.
 * But when the display_name hasn't been set (system fields that slipped in
 * via the orphan fallback above, or a freshly-seeded org), fall back to a
 * Title-Case rendering of the key.
 */
function toTitleCase(s: string): string {
  return s
    .split(/[_\s]+/)
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ""))
    .join(" ");
}
