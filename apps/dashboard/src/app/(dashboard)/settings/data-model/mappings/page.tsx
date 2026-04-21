"use client";

/**
 * Data-model cleanup Phase 2 — Mappings page de-clutter.
 *
 * Today the pipeline's OCR-alias path (Phase 5b of the main refactor) uses
 * only `match_value` + `canonical_field_id` + `section_type` from each row.
 * The other columns (`match_mode`, `priority`, `is_ignored`, `cast_options`,
 * `vendor_name_pattern`) exist in the table but don't run in v1 — they're
 * legacy FieldMapper knobs from before the LLM-owned canonicalisation model.
 * Showing them in the admin grid misleads users into thinking they can tune
 * extraction via those knobs.
 *
 * This page therefore shows just three columns: PDF label, Canonical field
 * (resolved to its human display name + section), and actions (placeholder —
 * Phase 5 wires Add/Edit/Delete). The old "Category Rules" section is gone
 * because classification is deferred entirely.
 */

import { useEffect, useMemo, useState, useCallback } from "react";
import { GlassCard, GlassCardContent, GlassCardHeader } from "@/components/ui/glass-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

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

export default function MappingsPage() {
  const [mappings, setMappings] = useState<Mapping[]>([]);
  const [fields, setFields] = useState<CanonicalField[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setError(null);
      const [mapRes, fieldRes] = await Promise.all([
        fetch("/api/settings/data-model/mappings"),
        fetch("/api/settings/data-model/fields"),
      ]);
      if (!mapRes.ok || !fieldRes.ok) {
        setError("Failed to load mappings. Please try again.");
        return;
      }
      setMappings(await mapRes.json());
      setFields(await fieldRes.json());
    } catch {
      setError("Failed to connect to the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Resolve canonical_field_id → {display_name, section_type, field_key}.
  // Admin-grade UX: show "Route (route)" not the UUID; show the field's own
  // section rather than the mapping's section_type when they agree (they
  // always should — Phase 9 enforces this on create).
  const fieldById = useMemo(() => {
    const map = new Map<string, CanonicalField>();
    for (const f of fields) map.set(f.id, f);
    return map;
  }, [fields]);

  if (loading) {
    return (
      <div className="text-sm text-[var(--text-secondary)]">
        Loading mappings...
      </div>
    );
  }

  if (error) {
    return <div className="text-sm text-red-600">{error}</div>;
  }

  return (
    <div className="space-y-6">
      <GlassCard>
        <GlassCardHeader>
          <h3 className="text-base font-medium">Term Mappings</h3>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Aliases the LLM matches to your canonical fields during
            extraction. Changes take effect on the next upload.
          </p>
        </GlassCardHeader>
        <GlassCardContent>
          {mappings.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)] py-4 text-center">
              No term mappings yet. Reviewers can create them from the
              Configure Fields sheet on the review page.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>PDF label</TableHead>
                  <TableHead>Canonical field</TableHead>
                  <TableHead>Section</TableHead>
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
                          <span>
                            {field.display_name}{" "}
                            <span className="text-[var(--text-secondary)] font-mono text-xs">
                              ({field.field_key})
                            </span>
                          </span>
                        ) : (
                          // Orphan mapping — the canonical field was deleted
                          // but the mapping row still points at its UUID.
                          // Surface as a warning so admins can notice + clean
                          // up (the row isn't doing anything in the pipeline
                          // anyway — OCR alias list ignores unresolved IDs).
                          <span className="text-amber-600 text-xs">
                            (orphaned — field deleted)
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        {m.section_type}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </GlassCardContent>
      </GlassCard>
    </div>
  );
}
