import type { SupabaseClientManager } from "../../db.js";
import type { SystemCanonicalField } from "../../models.js";

const TABLE = "system_canonical_fields";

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

export class SystemCanonicalFieldRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listActive(): Promise<SystemCanonicalField[]> {
    const [rowsRes, typeIndex] = await Promise.all([
      this.db.client
        .from(TABLE)
        .select("*")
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

  async listBySection(sectionType: string): Promise<SystemCanonicalField[]> {
    const [rowsRes, typeIndex] = await Promise.all([
      this.db.client
        .from(TABLE)
        .select("*")
        .eq("section_type", sectionType)
        .eq("is_active", true)
        .order("sort_order"),
      loadValueTypeIndex(this.db),
    ]);
    if (rowsRes.error) throw rowsRes.error;
    return (rowsRes.data ?? []).map((row) =>
      toModel(row as Record<string, unknown>, typeIndex),
    );
  }

  async getById(fieldId: string): Promise<SystemCanonicalField | null> {
    const [rowRes, typeIndex] = await Promise.all([
      this.db.client
        .from(TABLE)
        .select("*")
        .eq("id", fieldId)
        .maybeSingle(),
      loadValueTypeIndex(this.db),
    ]);
    if (rowRes.error) throw rowRes.error;
    if (!rowRes.data) return null;
    return toModel(rowRes.data as Record<string, unknown>, typeIndex);
  }

  async create(payload: Record<string, unknown>): Promise<SystemCanonicalField> {
    const { data, error } = await this.db.client.from(TABLE).insert(payload).select();
    if (error) throw error;
    const typeIndex = await loadValueTypeIndex(this.db);
    return toModel((data as Record<string, unknown>[])[0]!, typeIndex);
  }

  async update(fieldId: string, payload: Record<string, unknown>): Promise<SystemCanonicalField> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", fieldId)
      .select();
    if (error) throw error;
    const typeIndex = await loadValueTypeIndex(this.db);
    return toModel((data as Record<string, unknown>[])[0]!, typeIndex);
  }
}

function toModel(
  row: Record<string, unknown>,
  typeIndex: Map<string, { base_kind: string; parse_hint: Record<string, unknown> }>,
): SystemCanonicalField {
  const valueTypeId = row.value_type_id as string;
  const vt = typeIndex.get(valueTypeId);
  // Base metadata from the row, then fold in the joined value-type info so
  // downstream consumers find `base_kind` / `parse_hint` where they expect.
  const existingMeta = (row.type_metadata as Record<string, unknown>) ?? {};
  const enrichedMeta: Record<string, unknown> = {
    ...existingMeta,
    ...(vt ? { base_kind: vt.base_kind, parse_hint: vt.parse_hint } : {}),
  };
  return {
    id: row.id as string,
    section_type: row.section_type as string,
    field_key: row.field_key as string,
    display_name: row.display_name as string,
    value_type_id: valueTypeId,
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
