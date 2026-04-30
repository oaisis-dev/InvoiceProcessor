/**
 * Phase 7 — pure utility functions for the Configure Fields editor.
 *
 * slugifyLabel        — "Driver Name" → "driver_name"; collision-suffixed
 *                       with `_2` / `_3` against an existing-key set.
 * computeBoundLabels  — which literal PDF labels already have a canonical
 *                       field bound to them (persisted or pending).
 * computeUnboundForSection
 *                     — Section-scoped slice of an invoice's extras (header
 *                       from `details.extra_fields`, line item extras
 *                       unioned across rows), minus already-bound labels.
 *                       Source list for the "Bind from extracted" picker.
 */

const NON_SLUG_CHARS = /[^a-z0-9]+/g;
const TRIM_UNDERSCORES = /^_+|_+$/g;

export function slugifyLabel(
  label: string,
  takenKeys: ReadonlySet<string> = new Set(),
): string {
  const base = label
    .toLowerCase()
    .replace(NON_SLUG_CHARS, "_")
    .replace(TRIM_UNDERSCORES, "");

  if (!base) return disambiguate("field", takenKeys);
  return disambiguate(base, takenKeys);
}

function disambiguate(base: string, takenKeys: ReadonlySet<string>): string {
  if (!takenKeys.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base}_${i}`;
    if (!takenKeys.has(candidate)) return candidate;
  }
  return `${base}_${Date.now()}`;
}

// ---------------------------------------------------------------------------
// Bound-label tracking
// ---------------------------------------------------------------------------

/** Canonical-field shape the mapping joins against. */
interface FieldLike {
  id: string;
  field_key: string;
}

interface MappingLike {
  canonical_field_id: string;
  match_value: string;
}

interface PendingFieldLike {
  tempId: string;
  field_key: string;
  binding:
    | null
    | { kind: "extracted"; label: string; value: string }
    | { kind: "custom"; label: string };
}

/**
 * Returns the set of literal PDF labels that are already bound — either via a
 * persisted org_term_mapping OR a pending draft's binding. Case-insensitive;
 * returned labels are lowercased for comparison convenience.
 */
export function computeBoundLabels(params: {
  orgMappings: MappingLike[];
  orgFields: FieldLike[];
  pendingFields: PendingFieldLike[];
}): Set<string> {
  const out = new Set<string>();
  const orgFieldIds = new Set(params.orgFields.map((f) => f.id));
  for (const m of params.orgMappings) {
    if (!orgFieldIds.has(m.canonical_field_id)) continue;
    const v = m.match_value?.trim().toLowerCase();
    if (v) out.add(v);
  }
  for (const f of params.pendingFields) {
    if (!f.binding) continue;
    // Both extracted and custom bindings expose the same `label` shape.
    const label = f.binding.label?.trim().toLowerCase();
    if (label) out.add(label);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Unbound-labels derivation for the picker
// ---------------------------------------------------------------------------

export interface UnboundLabel {
  /**
   * Which canonical section the extra was extracted from. "header" covers
   * `normalized_document.details.extra_fields` (header + summary share that
   * dict in the OCR canonical model); "line_item" covers the union of
   * per-row `line_items[i].extra_fields`.
   */
  section_key: "header" | "line_item";
  label: string;
  value: string;
}

/**
 * Filter a pre-built `UnboundLabel[]` to those still unbound, optionally
 * scoping to one section. Used to feed the "Bind from extracted" picker per
 * section block, and the bottom "Unbound in extraction" strip (no scope).
 *
 * Insertion order is preserved so the picker is deterministic.
 */
export function computeUnboundForSection(params: {
  extras: ReadonlyArray<UnboundLabel> | null | undefined;
  boundLabelsLower: ReadonlySet<string>;
  /** When set, returns only extras matching this section_key. */
  sectionKey?: UnboundLabel["section_key"];
}): UnboundLabel[] {
  const extras = params.extras;
  if (!extras || extras.length === 0) return [];
  const out: UnboundLabel[] = [];
  for (const entry of extras) {
    if (params.sectionKey && entry.section_key !== params.sectionKey) continue;
    if (params.boundLabelsLower.has(entry.label.trim().toLowerCase())) continue;
    out.push(entry);
  }
  return out;
}
