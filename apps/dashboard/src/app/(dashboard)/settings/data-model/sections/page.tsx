"use client";

/**
 * Data-model cleanup Phase 4 — Sections admin page.
 *
 * First-class management UI for org_sections (first-class since Phase 5c of
 * the main refactor). Complements the inline "+ Create new section" affordance
 * in the Configure Fields sheet — admins can create / rename / archive
 * custom sections here without needing an invoice under review.
 *
 * System rows are read-only. Archive (is_active=false) hides the section from
 * the review form but keeps its field rows and existing invoice data intact.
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
import { Plus, Pencil, Archive, ArchiveRestore } from "lucide-react";
import { toast } from "sonner";
import {
  SectionEditorDialog,
  type EditableSection,
} from "@/components/settings/data-model/section-editor-dialog";

type Section = {
  id: string;
  key: string;
  display_name: string;
  sort_order: number;
  is_system: boolean;
  is_active: boolean;
};

type Field = { section_type: string };

export default function SectionsPage() {
  const [sections, setSections] = useState<Section[]>([]);
  const [fields, setFields] = useState<Field[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<EditableSection | null>(null);

  const fetchAll = useCallback(async () => {
    try {
      setError(null);
      const [secRes, fieldRes] = await Promise.all([
        fetch("/api/settings/data-model/sections"),
        fetch("/api/settings/data-model/fields"),
      ]);
      if (!secRes.ok) {
        setError("Failed to load sections.");
        return;
      }
      setSections(await secRes.json());
      if (fieldRes.ok) setFields(await fieldRes.json());
    } catch {
      setError("Failed to connect to the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  // Field counts per section, used in the table.
  const fieldCountByKey = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of fields) {
      counts.set(f.section_type, (counts.get(f.section_type) ?? 0) + 1);
    }
    return counts;
  }, [fields]);

  function openCreate() {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEdit(section: Section) {
    setEditing({
      id: section.id,
      key: section.key,
      display_name: section.display_name,
    });
    setDialogOpen(true);
  }

  async function toggleArchive(section: Section) {
    const nextActive = !section.is_active;
    const verb = nextActive ? "Restore" : "Archive";
    const confirmed = window.confirm(
      `${verb} "${section.display_name}"?\n\n` +
        (nextActive
          ? "The section will re-appear in the review form and its fields will render again."
          : "The section will be hidden from the review form. Existing field data stays intact; restore any time to bring it back."),
    );
    if (!confirmed) return;
    try {
      const res = await fetch(`/api/settings/data-model/sections/${section.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: nextActive }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error ?? `${verb} failed (${res.status})`);
      }
      toast.success(
        nextActive
          ? `Restored "${section.display_name}"`
          : `Archived "${section.display_name}"`,
      );
      fetchAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `${verb} failed`);
    }
  }

  if (loading) {
    return (
      <div className="text-sm text-[var(--text-secondary)]">
        Loading sections...
      </div>
    );
  }

  if (error) {
    return <div className="text-sm text-red-600">{error}</div>;
  }

  const sorted = [...sections].sort((a, b) => a.sort_order - b.sort_order);

  return (
    <div className="space-y-6">
      <GlassCard>
        <GlassCardHeader>
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-medium">Sections</h3>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                Group canonical fields in the review form. Three are built in
                (Header / Summary / Line Items); custom sections appear
                alongside them.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={openCreate}>
              <Plus className="size-4 mr-1" /> Create custom section
            </Button>
          </div>
        </GlassCardHeader>
        <GlassCardContent>
          {sorted.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)] py-4 text-center">
              No sections configured. System sections are seeded per
              organization; if none are visible, contact support.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Key</TableHead>
                  <TableHead>Display name</TableHead>
                  <TableHead className="text-center">Fields</TableHead>
                  <TableHead>Scope</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-20 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((s) => (
                  <TableRow
                    key={s.id}
                    className={s.is_active ? "" : "opacity-50"}
                  >
                    <TableCell className="font-mono text-xs">
                      {s.key}
                    </TableCell>
                    <TableCell>{s.display_name}</TableCell>
                    <TableCell className="text-center tabular-nums">
                      {fieldCountByKey.get(s.key) ?? 0}
                    </TableCell>
                    <TableCell>
                      <Badge variant={s.is_system ? "secondary" : "default"}>
                        {s.is_system ? "System" : "Custom"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {s.is_active ? (
                        <span className="text-xs text-[var(--text-secondary)]">
                          Active
                        </span>
                      ) : (
                        <Badge variant="outline" className="text-xs">
                          Archived
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {s.is_system ? (
                        <span
                          className="text-[10px] text-[var(--text-secondary)]"
                          title="Built-in sections can't be renamed or archived"
                        >
                          built-in
                        </span>
                      ) : (
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => openEdit(s)}
                            title="Rename"
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => toggleArchive(s)}
                            title={s.is_active ? "Archive" : "Restore"}
                          >
                            {s.is_active ? (
                              <Archive className="size-3.5" />
                            ) : (
                              <ArchiveRestore className="size-3.5" />
                            )}
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </GlassCardContent>
      </GlassCard>

      <SectionEditorDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        onSaved={fetchAll}
      />
    </div>
  );
}
