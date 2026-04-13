import type { SupabaseClientManager } from "../../db.js";
import type { OrgCanonicalField } from "../../models.js";

const TABLE = "org_canonical_fields";

export class OrgCanonicalFieldRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listActive(orgId: string): Promise<OrgCanonicalField[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .order("section_type")
      .order("sort_order");
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async listAll(orgId: string): Promise<OrgCanonicalField[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .order("section_type")
      .order("sort_order");
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async getById(
    orgId: string,
    fieldId: string,
  ): Promise<OrgCanonicalField | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("id", fieldId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async findByKey(
    orgId: string,
    sectionType: string,
    fieldKey: string,
  ): Promise<OrgCanonicalField | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("section_type", sectionType)
      .ilike("field_key", fieldKey)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async create(payload: Record<string, unknown>): Promise<OrgCanonicalField> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .insert(payload)
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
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
    return toModel((data as Record<string, unknown>[])[0]!);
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

function toModel(row: Record<string, unknown>): OrgCanonicalField {
  return {
    id: row.id as string,
    org_id: row.org_id as string,
    section_type: row.section_type as string,
    field_key: row.field_key as string,
    display_name: row.display_name as string,
    value_type_id: row.value_type_id as string,
    source_system_field_id: (row.source_system_field_id as string) ?? null,
    type_metadata: (row.type_metadata as Record<string, unknown>) ?? {},
    is_required: (row.is_required as boolean) ?? false,
    show_in_review: (row.show_in_review as boolean) ?? true,
    show_in_export: (row.show_in_export as boolean) ?? true,
    sort_order: (row.sort_order as number) ?? 0,
    is_active: (row.is_active as boolean) ?? true,
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
