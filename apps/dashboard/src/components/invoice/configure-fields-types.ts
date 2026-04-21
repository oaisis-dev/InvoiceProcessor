/**
 * Phase 7 — shared types for the Configure Fields editor.
 *
 * Every pending draft carries a `realId: string | null` slot so Phase 9's
 * atomic persist can skip already-created rows on retry. Until Approve runs,
 * `realId` stays null and the draft lives only in the sheet's client state.
 */

export type DataType = "text" | "string" | "date" | "currency_amount" | "number" | "boolean";

/**
 * org-wide | invoice — org fields hit POST /api/org/fields on Approve; invoice
 * fields only write into normalized_document.details.extra_fields for the
 * current invoice. Scope is panel-level (applies to every pending row).
 */
export type PendingScope = "org" | "invoice";

export interface PendingSection {
  /** Client-side tempId while unsaved; becomes real id after POST /api/org/sections. */
  tempId: string;
  realId: string | null;
  key: string;           // lowercased slug
  display_name: string;
  /** Staged sort_order — unstyled by Phase 7, defaults to 100. */
  sort_order: number;
}

export interface PendingField {
  tempId: string;
  realId: string | null;
  /** Matches an existing org_sections.key (system or custom, or a pending section's key). */
  section_key: string;
  field_key: string;     // slug (auto-generated from label, user-overridable)
  display_name: string;  // user-facing label
  data_type: DataType;
  /**
   * One of:
   *   - null            — manual-entry field, no binding
   *   - { label, value } — bind to a literal PDF label present in THIS invoice's
   *                       normalized_document.details.extra_fields. Phase 9 turns
   *                       this into an org_term_mappings row on Apply.
   */
  binding:
    | null
    | { kind: "extracted"; label: string; value: string }
    | { kind: "custom"; label: string };
}

export interface PendingMapping {
  tempId: string;
  realId: string | null;
  canonical_field_tempId: string; // links to PendingField.tempId before realId resolves
  match_value: string;
}

export interface PendingConfig {
  sections: PendingSection[];
  fields: PendingField[];
  mappings: PendingMapping[];
  scope: PendingScope;
}

/**
 * Factory (not a shared constant) so consumers can't accidentally mutate
 * the default and poison every subsequent caller. `setPendingConfig` uses
 * this on invoice switch + sheet open.
 */
export function createEmptyPendingConfig(): PendingConfig {
  return {
    sections: [],
    fields: [],
    mappings: [],
    scope: "org",
  };
}
