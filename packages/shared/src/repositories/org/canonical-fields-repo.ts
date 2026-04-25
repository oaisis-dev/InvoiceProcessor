import type { SupabaseClientManager } from "../../db.js";
import { OrgCanonicalFieldRepository } from "./org-canonical-field-repo.js";
import { OrgTermMappingRepository } from "./org-term-mapping-repo.js";
import { SystemCanonicalFieldRepository } from "../system/system-canonical-field-repo.js";
import { SystemTermMappingRepository } from "../system/system-term-mapping-repo.js";
import { ValueTypeRepository } from "../system/value-type-repo.js";

/**
 * Phase 5b — the merged canonical-fields view the worker sends to OCR.
 *
 * Shape matches `CanonicalFieldSpec` on the OCR side (apps/ocr-service/src/extraction/models.py).
 * OCR builds a dynamic Pydantic model from this list + injects alias hints into
 * the prompt; Gemini then returns the PerInvoiceResult shape directly.
 */
export type CanonicalFieldSectionType = "header" | "summary" | "line_item";

export type CanonicalFieldDataType =
  | "text"
  | "string"
  | "number"
  | "currency_amount"
  | "date"
  | "boolean"
  | "enum";

export interface CanonicalFieldSpec {
  field_key: string;
  display_name: string;
  section_type: CanonicalFieldSectionType;
  data_type: CanonicalFieldDataType;
  aliases: string[];
}

const KNOWN_SECTIONS: ReadonlySet<CanonicalFieldSectionType> = new Set([
  "header",
  "summary",
  "line_item",
]);

const KNOWN_DATA_TYPES: ReadonlySet<CanonicalFieldDataType> = new Set([
  "text",
  "string",
  "number",
  "currency_amount",
  "date",
  "boolean",
  "enum",
]);

function normalizeSection(value: string): CanonicalFieldSectionType {
  const lower = value.toLowerCase() as CanonicalFieldSectionType;
  return KNOWN_SECTIONS.has(lower) ? lower : "header";
}

function normalizeDataType(code: string): CanonicalFieldDataType {
  const lower = code.toLowerCase() as CanonicalFieldDataType;
  return KNOWN_DATA_TYPES.has(lower) ? lower : "text";
}

function dedupeAliases(values: string[]): string[] {
  const out: string[] = [];
  for (const raw of values) {
    const alias = raw.trim();
    if (!alias) continue;
    if (out.some((existing) => existing.toLowerCase() === alias.toLowerCase())) {
      continue;
    }
    out.push(alias);
  }
  return out;
}

function deriveDefaultAliases(slot: {
  field_key: string;
  display_name: string;
}): string[] {
  const aliases = new Set<string>();
  if (slot.display_name.trim()) aliases.add(slot.display_name.trim());
  if (slot.field_key.trim()) {
    aliases.add(slot.field_key.trim());
    aliases.add(slot.field_key.trim().replace(/_/g, " "));
    if (/_amount$/i.test(slot.field_key)) {
      aliases.add(slot.field_key.trim().replace(/_amount$/i, "").replace(/_/g, " "));
    }
  }
  return [...aliases];
}

interface Slot {
  field_key: string;
  display_name: string;
  section_type: CanonicalFieldSectionType;
  data_type: CanonicalFieldDataType;
  /** Every canonical_field_id (system + org override) that should collect aliases for this slot. */
  canonicalFieldIds: Set<string>;
}

/**
 * Merges `system_canonical_fields ∪ org_canonical_fields` for an org and
 * aggregates matching `system_term_mappings ∪ org_term_mappings` into a
 * per-field `aliases[]` array. Cross-field collisions use the org's field as
 * the canonical spec (org wins).
 *
 * Exposed method: `listForOrg(orgId)` — returns the full spec list the worker
 * sends to OCR in one request.
 */
export class CanonicalFieldsRepository {
  private readonly system: SystemCanonicalFieldRepository;
  private readonly org: OrgCanonicalFieldRepository;
  private readonly systemMappings: SystemTermMappingRepository;
  private readonly orgMappings: OrgTermMappingRepository;
  private readonly valueTypes: ValueTypeRepository;

  constructor(db: SupabaseClientManager) {
    this.system = new SystemCanonicalFieldRepository(db);
    this.org = new OrgCanonicalFieldRepository(db);
    this.systemMappings = new SystemTermMappingRepository(db);
    this.orgMappings = new OrgTermMappingRepository(db);
    this.valueTypes = new ValueTypeRepository(db);
  }

  async listForOrg(orgId: string): Promise<CanonicalFieldSpec[]> {
    const [sysFields, orgFields, sysMaps, orgMaps, types] = await Promise.all([
      this.system.listActive(),
      this.org.listActive(orgId),
      this.systemMappings.listActive(),
      this.orgMappings.listActive(orgId),
      this.valueTypes.listActive(),
    ]);

    // value_type_id → value-type code (string / currency_amount / date / …).
    const typeCode = new Map<string, string>();
    for (const t of types) typeCode.set(t.id, t.code);

    // Merge fields. Key: lowercased (section:field_key) — org wins on collision.
    const slotKey = (section: string, field: string) =>
      `${section.toLowerCase()}:${field.toLowerCase()}`;

    const slots = new Map<string, Slot>();

    for (const f of sysFields) {
      const key = slotKey(f.section_type, f.field_key);
      slots.set(key, {
        field_key: f.field_key,
        display_name: f.display_name,
        section_type: normalizeSection(f.section_type),
        data_type: normalizeDataType(typeCode.get(f.value_type_id) ?? "string"),
        canonicalFieldIds: new Set([f.id]),
      });
    }

    for (const f of orgFields) {
      const key = slotKey(f.section_type, f.field_key);
      const existing = slots.get(key);
      const slot: Slot = {
        field_key: f.field_key,
        display_name: f.display_name,
        section_type: normalizeSection(f.section_type),
        data_type: normalizeDataType(typeCode.get(f.value_type_id) ?? "string"),
        canonicalFieldIds: new Set(existing?.canonicalFieldIds ?? []),
      };
      slot.canonicalFieldIds.add(f.id);
      if (f.source_system_field_id) {
        slot.canonicalFieldIds.add(f.source_system_field_id);
      }
      slots.set(key, slot);
    }

    // canonical_field_id → Slot index for alias aggregation.
    const fieldIdToSlot = new Map<string, Slot>();
    for (const slot of slots.values()) {
      for (const id of slot.canonicalFieldIds) fieldIdToSlot.set(id, slot);
    }

    // Collect aliases, ordered-set semantics per slot (first occurrence wins).
    const slotAliases = new Map<Slot, string[]>();
    const pushAlias = (slot: Slot, raw: string) => {
      const alias = raw.trim();
      if (!alias) return;
      const list = slotAliases.get(slot);
      if (!list) {
        slotAliases.set(slot, [alias]);
        return;
      }
      if (!list.some((existing) => existing.toLowerCase() === alias.toLowerCase())) {
        list.push(alias);
      }
    };

    for (const m of sysMaps) {
      if (m.is_ignored) continue;
      const slot = fieldIdToSlot.get(m.canonical_field_id);
      if (slot) pushAlias(slot, m.match_value);
    }
    for (const m of orgMaps) {
      if (m.is_ignored) continue;
      const slot = fieldIdToSlot.get(m.canonical_field_id);
      if (slot) pushAlias(slot, m.match_value);
    }

    const out: CanonicalFieldSpec[] = [];
    for (const slot of slots.values()) {
      const generatedAliases = deriveDefaultAliases(slot);
      const mappingAliases = slotAliases.get(slot) ?? [];
      out.push({
        field_key: slot.field_key,
        display_name: slot.display_name,
        section_type: slot.section_type,
        data_type: slot.data_type,
        aliases: dedupeAliases([...generatedAliases, ...mappingAliases]),
      });
    }
    return out;
  }
}
