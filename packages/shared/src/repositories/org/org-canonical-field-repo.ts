import type { SupabaseClientManager } from "../../db.js";
import type { OrgCanonicalField } from "../../models.js";

const TABLE = "org_canonical_fields";

/**
 * Per-row `type_metadata` on canonical fields is normally empty ({}) — the
 * authoritative `base_kind` + `parse_hint` live in `canonical_value_types`
 * and are looked up via `value_type_id`. Downstream consumers (notably the
 * NormalizationEngine's ValueCaster) read `type_metadata.base_kind`, so we
 * fold the joined value-type columns into `type_metadata` at read time.
 * Without this, `base_kind` defaults to "text" and numbers get stringified.
 */
async function loadValueTypeIndex(
  db: SupabaseClientManager,
): Promise<Map<string, { base_kind: string; parse_hint: Record<string, unknown> }>> {
  const { data, error } = await db.client
    .from("canonical_value_types")
    .select("id, base_kind, parse_hint");
  if (error) throw error;
  const out = new Map<string, { base_kind: string; parse_hint: Record<string, unknown> }>();
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    out.set(row.id as string, {
      base_kind: (row.base_kind as string) ?? "text",
      parse_hint: (row.parse_hint as Record<string, unknown>) ?? {},
    });
  }
  return out;
}

export class OrgCanonicalFieldRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listActive(orgId: string): Promise<OrgCanonicalField[]> {
    const [rowsRes, typeIndex] = await Promise.all([
      this.db.client
        .from(TABLE)
        .select("*")
        .eq("org_id", orgId)
        .eq("is_active", true)
        .order("section_type")
        .order("sort_order"),
      loadValueTypeIndex(this.db),
    ]);
    if (rowsRes.error) throw rowsRes.error;
    return (rowsRes.data ?? []).map((row) =>
      toModel(row as Record<string, unknown>, typeIndex),
    );
  }

  async listAll(orgId: string): Promise<OrgCanonicalField[]> {
    const [rowsRes, typeIndex] = await Promise.all([
      this.db.client
        .from(TABLE)
        .select("*")
        .eq("org_id", orgId)
        .order("section_type")
        .order("sort_order"),
      loadValueTypeIndex(this.db),
    ]);
    if (rowsRes.error) throw rowsRes.error;
    return (rowsRes.data ?? []).map((row) =>
      toModel(row as Record<string, unknown>, typeIndex),
    );
  }

  async getById(
    orgId: string,
    fieldId: string,
  ): Promise<OrgCanonicalField | null> {
    const [rowRes, typeIndex] = await Promise.all([
      this.db.client
        .from(TABLE)
        .select("*")
        .eq("org_id", orgId)
        .eq("id", fieldId)
        .maybeSingle(),
      loadValueTypeIndex(this.db),
    ]);
    if (rowRes.error) throw rowRes.error;
    if (!rowRes.data) return null;
    return toModel(rowRes.data as Record<string, unknown>, typeIndex);
  }

  async findByKey(
    orgId: string,
    sectionType: string,
    fieldKey: string,
  ): Promise<OrgCanonicalField | null> {
    const [rowRes, typeIndex] = await Promise.all([
      this.db.client
        .from(TABLE)
        .select("*")
        .eq("org_id", orgId)
        .eq("section_type", sectionType)
        .ilike("field_key", fieldKey)
        .maybeSingle(),
      loadValueTypeIndex(this.db),
    ]);
    if (rowRes.error) throw rowRes.error;
    if (!rowRes.data) return null;
    return toModel(rowRes.data as Record<string, unknown>, typeIndex);
  }

  async create(payload: Record<string, unknown>): Promise<OrgCanonicalField> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .insert(payload)
      .select();
    if (error) throw error;
    const typeIndex = await loadValueTypeIndex(this.db);
    return toModel((data as Record<string, unknown>[])[0]!, typeIndex);
  }

  async update(
    orgId: string,
    fieldId: string,
    payload: Record<string, unknown>,
  ): Promise<OrgCanonicalField> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("org_id", orgId)
      .eq("id", fieldId)
      .select();
    if (error) throw error;
    const typeIndex = await loadValueTypeIndex(this.db);
    return toModel((data as Record<string, unknown>[])[0]!, typeIndex);
  }

  async delete(orgId: string, fieldId: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .delete()
      .eq("org_id", orgId)
      .eq("id", fieldId);
    if (error) throw error;
  }
}

function toModel(
  row: Record<string, unknown>,
  typeIndex: Map<string, { base_kind: string; parse_hint: Record<string, unknown> }>,
): OrgCanonicalField {
  const valueTypeId = row.value_type_id as string;
  const vt = typeIndex.get(valueTypeId);
  const existingMeta = (row.type_metadata as Record<string, unknown>) ?? {};
  const enrichedMeta: Record<string, unknown> = {
    ...existingMeta,
    ...(vt ? { base_kind: vt.base_kind, parse_hint: vt.parse_hint } : {}),
  };
  return {
    id: row.id as string,
    org_id: row.org_id as string,
    section_type: row.section_type as string,
    field_key: row.field_key as string,
    display_name: row.display_name as string,
    value_type_id: valueTypeId,
    source_system_field_id: (row.source_system_field_id as string) ?? null,
    type_metadata: enrichedMeta,
    is_required: (row.is_required as boolean) ?? false,
    show_in_review: (row.show_in_review as boolean) ?? true,
    show_in_export: (row.show_in_export as boolean) ?? true,
    sort_order: (row.sort_order as number) ?? 0,
    is_active: (row.is_active as boolean) ?? true,
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
