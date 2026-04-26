/**
 * Phase 9 — Atomic persist on Save/Approve.
 *
 * Orchestrates the API sequence that flushes the review page's local state
 * to the backend in one user-facing action. Replaces the separate `saveMutation`
 * + `approveMutation` in `review-page-client.tsx`.
 *
 * Scope-branching (driven by `pendingConfig.scope`):
 *
 *   scope = "org"      — default. Pending fields become org_canonical_fields +
 *                        org_term_mappings rows (available for future invoices),
 *                        values land in this invoice's normalized_document.details.
 *
 *   scope = "invoice"  — pending fields stay local. Values land in
 *                        normalized_document.details.extra_fields, keyed by the
 *                        user-typed display_name. No org mutations.
 *
 * Idempotency: each PendingSection / PendingField / PendingMapping carries a
 * `realId: string | null` slot. On partial failure, `persistAll` returns an
 * updated PendingConfig with realIds populated for the items that did land.
 * The caller replaces its pendingConfig with this return value, so a retry
 * skips anything already-created (we check `realId !== null` before POSTing).
 *
 * 409 on POST `/api/settings/data-model/fields` — the backend emits a typed
 * `field_key_conflict` body containing `existing_id`. We read it and treat
 * the field as "already exists for this org" — same effect as a successful
 * create, no error surfaced.
 */

import type {
  PendingConfig,
  PendingField,
  PendingMapping,
  PendingScope,
  PendingSection,
} from "@/components/invoice/configure-fields-types";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type PersistStep =
  | "sections"
  | "fields"
  | "mappings"
  | "invoice"
  | "approve";

export class PersistError extends Error {
  constructor(
    public readonly step: PersistStep,
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "PersistError";
  }
}

export interface PersistArgs {
  invoiceId: string;
  pendingConfig: PendingConfig;
  /** Per-field user edits keyed by field_key (core columns + pending field_keys). */
  editedMetadata: Record<string, unknown>;
  /** null means "line items not edited". An array is sent as-is to PUT. */
  editedLineItems: Record<string, unknown>[] | null;
  /**
   * Whether to POST /approve after the save succeeds. Save-draft passes false;
   * Confirm Invoice passes true.
   */
  approve: boolean;
  /**
   * Optional fetch override so tests can stub network calls without touching
   * MSW or global fetch. Defaults to `globalThis.fetch`.
   */
  fetchImpl?: typeof fetch;
}

export interface PersistResult {
  /** PendingConfig with realIds populated for everything that landed. */
  updatedPendingConfig: PendingConfig;
  /** True if the invoice PUT succeeded. */
  invoiceSaved: boolean;
  /** True if /approve succeeded (only attempted when `approve: true`). */
  approved: boolean;
}

// ---------------------------------------------------------------------------
// Top-level field columns (mirrors PUT /invoices/[id] route's allowlist).
// Any editedMetadata key matching one of these goes to the top-level columns
// AND to normalized_document.details (so both the flat columns and the
// canonical storage stay in sync). Pending field_keys take the canonical-only
// path (no flat column).
// ---------------------------------------------------------------------------

const TOP_LEVEL_COLUMNS = new Set([
  "vendor_name",
  "vendor_address",
  "invoice_number",
  "invoice_date",
  "due_date",
  "payment_terms",
  "purchase_order_number",
  "total_amount",
  "subtotal_amount",
  "tax_amount",
  "tax_rate",
  "currency",
  "customer_name",
  "customer_address",
  "vendor_phone",
  "vendor_email",
]);

// ---------------------------------------------------------------------------
// Orchestrator
// ---------------------------------------------------------------------------

export async function persistAll(args: PersistArgs): Promise<PersistResult> {
  const fetchImpl = args.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const { invoiceId, pendingConfig, editedMetadata, editedLineItems, approve } =
    args;

  // Start from a deep-enough clone so we can mutate realId slots as each POST
  // succeeds without leaking back into the caller's React state until we
  // return the final snapshot.
  let workingConfig: PendingConfig = {
    sections: pendingConfig.sections.map((s) => ({ ...s })),
    fields: pendingConfig.fields.map((f) => ({ ...f })),
    mappings: pendingConfig.mappings.map((m) => ({ ...m })),
    scope: pendingConfig.scope,
  };

  // ── Scope=org: POST sections → fields → mappings ────────────────────────
  if (workingConfig.scope === "org") {
    workingConfig = {
      ...workingConfig,
      sections: await persistSections(fetchImpl, workingConfig.sections),
    };
    // org_canonical_fields.value_type_id is a FK into canonical_value_types —
    // the client stages a `data_type` string (e.g. "currency_amount") but the
    // POST /fields body needs the UUID. Fetch the lookup once per run.
    const valueTypeByCode =
      workingConfig.fields.some((f) => f.realId === null)
        ? await fetchValueTypeLookup(fetchImpl)
        : new Map<string, string>();
    workingConfig = {
      ...workingConfig,
      fields: await persistFields(fetchImpl, workingConfig.fields, valueTypeByCode),
    };
    workingConfig = {
      ...workingConfig,
      mappings: await persistMappingsFromFields(
        fetchImpl,
        workingConfig.mappings,
        workingConfig.fields,
      ),
    };
  }

  // ── Invoice PUT — always runs ───────────────────────────────────────────
  const putBody = buildInvoicePutBody({
    scope: workingConfig.scope,
    pendingFields: workingConfig.fields,
    editedMetadata,
    editedLineItems,
  });

  let invoiceSaved = false;
  if (hasAnyWrite(putBody)) {
    await fetchJson(
      fetchImpl,
      `/api/invoices/${invoiceId}`,
      "PUT",
      putBody,
      "invoice",
    );
    invoiceSaved = true;
  } else {
    // Nothing to write — treat as already-clean.
    invoiceSaved = true;
  }

  // ── Approve POST — only when caller asked for it ────────────────────────
  let approved = false;
  if (approve) {
    await fetchJson(
      fetchImpl,
      `/api/invoices/${invoiceId}/approve`,
      "POST",
      undefined,
      "approve",
    );
    approved = true;
  }

  return {
    updatedPendingConfig: workingConfig,
    invoiceSaved,
    approved,
  };
}

// ---------------------------------------------------------------------------
// Step: sections
// ---------------------------------------------------------------------------

async function persistSections(
  fetchImpl: typeof fetch,
  sections: PendingSection[],
): Promise<PendingSection[]> {
  const out: PendingSection[] = [];
  for (const section of sections) {
    if (section.realId !== null) {
      out.push(section);
      continue;
    }
    try {
      const body = {
        key: section.key,
        display_name: section.display_name,
        sort_order: section.sort_order,
      };
      const res = await fetchImpl(`/api/settings/data-model/sections`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 409) {
        const payload = (await res.json()) as { existing_id?: string };
        if (!payload.existing_id) {
          throw new PersistError(
            "sections",
            `409 on POST /sections but no existing_id in response`,
          );
        }
        out.push({ ...section, realId: payload.existing_id });
        continue;
      }
      if (!res.ok) {
        throw new PersistError(
          "sections",
          `POST /sections failed (${res.status})`,
        );
      }
      const created = (await res.json()) as { id: string };
      out.push({ ...section, realId: created.id });
    } catch (err) {
      if (err instanceof PersistError) throw err;
      throw new PersistError("sections", `POST /sections threw`, err);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Step: fields
// ---------------------------------------------------------------------------

/**
 * Resolves the UI-layer `data_type` (string code, possibly with a "text" alias)
 * to the DB-layer `value_type_id` UUID stored in `canonical_value_types`.
 * "text" collapses to "string" — the UI calls it "Text" but the canonical
 * code is "string".
 */
function resolveValueTypeId(
  dataType: string,
  map: Map<string, string>,
): string {
  const code = dataType === "text" ? "string" : dataType;
  const id = map.get(code);
  if (!id) {
    throw new PersistError(
      "fields",
      `unknown data_type '${dataType}' — no canonical_value_types row for code '${code}'`,
    );
  }
  return id;
}

async function fetchValueTypeLookup(
  fetchImpl: typeof fetch,
): Promise<Map<string, string>> {
  try {
    const res = await fetchImpl(`/api/settings/data-model/value-types`);
    if (!res.ok) {
      throw new PersistError(
        "fields",
        `GET /value-types failed (${res.status})`,
      );
    }
    const rows = (await res.json()) as Array<{ id: string; code: string }>;
    const map = new Map<string, string>();
    for (const row of rows) map.set(row.code, row.id);
    return map;
  } catch (err) {
    if (err instanceof PersistError) throw err;
    throw new PersistError("fields", `GET /value-types threw`, err);
  }
}

async function persistFields(
  fetchImpl: typeof fetch,
  fields: PendingField[],
  valueTypeByCode: Map<string, string>,
): Promise<PendingField[]> {
  const out: PendingField[] = [];
  for (const field of fields) {
    if (field.realId !== null) {
      out.push(field);
      continue;
    }
    try {
      const body = {
        section_type: field.section_key,
        field_key: field.field_key,
        display_name: field.display_name,
        value_type_id: resolveValueTypeId(field.data_type, valueTypeByCode),
      };
      const res = await fetchImpl(`/api/settings/data-model/fields`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 409) {
        const payload = (await res.json()) as {
          error?: string;
          existing_id?: string;
        };
        if (payload.error !== "field_key_conflict" || !payload.existing_id) {
          throw new PersistError(
            "fields",
            `409 on POST /fields without field_key_conflict payload`,
          );
        }
        out.push({ ...field, realId: payload.existing_id });
        continue;
      }
      if (!res.ok) {
        throw new PersistError(
          "fields",
          `POST /fields failed (${res.status})`,
        );
      }
      const created = (await res.json()) as { id: string };
      out.push({ ...field, realId: created.id });
    } catch (err) {
      if (err instanceof PersistError) throw err;
      throw new PersistError("fields", `POST /fields threw`, err);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Step: mappings
//
// Mappings come from TWO sources:
//  1. Explicit PendingMapping entries in pendingConfig.mappings (currently
//     none created by the Configure Fields sheet — reserved for future UI).
//  2. Derived from each PendingField whose `binding` is an extracted or
//     custom label — those imply a term-mapping row so that future invoices
//     with the same label auto-populate this canonical field.
//
// Both are deduped by (canonical_field_id, match_value).
// ---------------------------------------------------------------------------

async function persistMappingsFromFields(
  fetchImpl: typeof fetch,
  explicitMappings: PendingMapping[],
  persistedFields: PendingField[],
): Promise<PendingMapping[]> {
  const fieldByTempId = new Map<string, PendingField>();
  for (const f of persistedFields) fieldByTempId.set(f.tempId, f);

  // Derive implicit mappings from bindings. These carry no tempId/realId and
  // live in a parallel list — they are always sent fresh per persistAll call
  // (idempotency handled by the explicit mappings list for retries).
  type ImpliedMapping = {
    canonicalFieldId: string;
    sectionType: string;
    matchValue: string;
  };
  const implied: ImpliedMapping[] = [];
  for (const field of persistedFields) {
    if (!field.realId) continue;
    const b = field.binding;
    if (!b) continue;
    if (b.kind !== "extracted" && b.kind !== "custom") continue;
    const label = b.label.trim();
    if (!label) continue;
    implied.push({
      canonicalFieldId: field.realId,
      sectionType: field.section_key,
      matchValue: label,
    });
  }

  const seen = new Set<string>();
  const key = (cfId: string, mv: string) => `${cfId}::${mv.toLowerCase()}`;

  // 1. Send explicit mappings first — they may reference pending field tempIds.
  const outExplicit: PendingMapping[] = [];
  for (const mapping of explicitMappings) {
    if (mapping.realId !== null) {
      outExplicit.push(mapping);
      seen.add(
        key(
          fieldByTempId.get(mapping.canonical_field_tempId)?.realId ?? "?",
          mapping.match_value,
        ),
      );
      continue;
    }
    const field = fieldByTempId.get(mapping.canonical_field_tempId);
    if (!field?.realId) {
      throw new PersistError(
        "mappings",
        `mapping references unknown/unpersisted canonical_field_tempId=${mapping.canonical_field_tempId}`,
      );
    }
    const k = key(field.realId, mapping.match_value);
    if (seen.has(k)) {
      outExplicit.push(mapping);
      continue;
    }
    const created = await createMapping(
      fetchImpl,
      field.realId,
      field.section_key,
      mapping.match_value,
    );
    seen.add(k);
    outExplicit.push({ ...mapping, realId: created.id });
  }

  // 2. Send derived (implicit) mappings, skipping ones that collide with
  //    explicit ones. These are not tracked in PendingMapping[] — they are
  //    a side effect of having a field with a binding.
  for (const m of implied) {
    const k = key(m.canonicalFieldId, m.matchValue);
    if (seen.has(k)) continue;
    await createMapping(fetchImpl, m.canonicalFieldId, m.sectionType, m.matchValue);
    seen.add(k);
  }

  return outExplicit;
}

async function createMapping(
  fetchImpl: typeof fetch,
  canonicalFieldId: string,
  sectionType: string,
  matchValue: string,
): Promise<{ id: string }> {
  const body = {
    canonical_field_id: canonicalFieldId,
    section_type: sectionType,
    match_value: matchValue,
    match_mode: "normalized_exact",
  };
  const res = await fetchImpl(`/api/settings/data-model/mappings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new PersistError(
      "mappings",
      `POST /mappings failed (${res.status})`,
    );
  }
  return (await res.json()) as { id: string };
}

// ---------------------------------------------------------------------------
// Step: invoice PUT body
// ---------------------------------------------------------------------------

interface BuildBodyArgs {
  scope: PendingScope;
  pendingFields: PendingField[];
  editedMetadata: Record<string, unknown>;
  editedLineItems: Record<string, unknown>[] | null;
}

/**
 * Emits the PUT body for /api/invoices/[id].
 *
 * Layout by scope:
 *
 * Core field edits (vendor_name, invoice_number, etc.) — mirrored to both
 * top-level columns AND normalized_document.details. The route's allowlist
 * drops unknown top-level keys, so we don't need to filter here; but we do
 * need both targets because the route doesn't auto-sync them.
 *
 * Pending field edits + pre-populated bindings:
 *
 *   scope = "org"     → normalized_document.details[field_key]
 *   scope = "invoice" → normalized_document.details.extra_fields[display_name]
 *
 * A pending field's value is resolved as:
 *   editedMetadata[field_key] ?? binding.value (if binding.kind==="extracted")
 *     else undefined (manual-entry field left blank — nothing to write).
 */
function buildInvoicePutBody(args: BuildBodyArgs): Record<string, unknown> {
  const { scope, pendingFields, editedMetadata, editedLineItems } = args;

  const pendingKeys = new Set(pendingFields.map((f) => f.field_key));
  const pendingByKey = new Map<string, PendingField>();
  for (const f of pendingFields) pendingByKey.set(f.field_key, f);

  const body: Record<string, unknown> = {};
  const detailsPatch: Record<string, unknown> = {};
  const extraFieldsPatch: Record<string, unknown> = {};

  // 1) Core field edits — top-level + details mirror.
  for (const [key, value] of Object.entries(editedMetadata)) {
    if (pendingKeys.has(key)) continue;
    if (TOP_LEVEL_COLUMNS.has(key)) {
      body[key] = value;
      detailsPatch[key] = value;
    }
    // Keys that are neither top-level nor pending are dropped. The form
    // shouldn't emit any, but we guard defensively.
  }

  // 2) Pending field values.
  for (const field of pendingFields) {
    const edited = editedMetadata[field.field_key];
    const extractedFallback =
      field.binding && field.binding.kind === "extracted"
        ? field.binding.value
        : undefined;
    const value = edited !== undefined ? edited : extractedFallback;
    if (value === undefined) continue;

    if (scope === "org") {
      detailsPatch[field.field_key] = value;
    } else {
      // scope === "invoice" — key by display_name so reviewers see the PDF
      // label in the Configure Fields panel's Unbound strip after reload.
      extraFieldsPatch[field.display_name] = value;
    }
  }

  // 3) Assemble normalized_document patch.
  const hasDetailsWrite =
    Object.keys(detailsPatch).length > 0 ||
    Object.keys(extraFieldsPatch).length > 0;
  if (hasDetailsWrite) {
    const details: Record<string, unknown> = { ...detailsPatch };
    if (Object.keys(extraFieldsPatch).length > 0) {
      details.extra_fields = extraFieldsPatch;
    }
    body.normalized_document = { details };
  }

  // 4) Line items — pass through if edited.
  if (editedLineItems !== null) {
    body.line_items = editedLineItems;
  }

  return body;
}

function hasAnyWrite(body: Record<string, unknown>): boolean {
  return Object.keys(body).length > 0;
}

// ---------------------------------------------------------------------------
// Shared fetch helper — surfaces PersistError with the step tag.
// ---------------------------------------------------------------------------

async function fetchJson(
  fetchImpl: typeof fetch,
  url: string,
  method: string,
  body: unknown,
  step: PersistStep,
): Promise<unknown> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  try {
    const res = await fetchImpl(url, init);
    if (!res.ok) {
      throw new PersistError(step, `${method} ${url} failed (${res.status})`);
    }
    // /approve returns a body; /invoices PUT returns nothing in the success
    // branch of the dashboard route. Be permissive about an empty body.
    const text = await res.text();
    return text ? JSON.parse(text) : undefined;
  } catch (err) {
    if (err instanceof PersistError) throw err;
    throw new PersistError(step, `${method} ${url} threw`, err);
  }
}
