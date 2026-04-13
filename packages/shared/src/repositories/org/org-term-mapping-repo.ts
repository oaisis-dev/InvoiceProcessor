import type { SupabaseClientManager } from "../../db.js";
import type { OrgTermMapping } from "../../models.js";

const TABLE = "org_term_mappings";

export class OrgTermMappingRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listActive(orgId: string): Promise<OrgTermMapping[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .order("priority", { ascending: false });
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async listAll(orgId: string): Promise<OrgTermMapping[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .order("priority", { ascending: false });
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async getById(orgId: string, mappingId: string): Promise<OrgTermMapping | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("id", mappingId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async create(payload: Record<string, unknown>): Promise<OrgTermMapping> {
    const { data, error } = await this.db.client.from(TABLE).insert(payload).select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async update(orgId: string, mappingId: string, payload: Record<string, unknown>): Promise<OrgTermMapping> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("org_id", orgId)
      .eq("id", mappingId)
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async delete(orgId: string, mappingId: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .delete()
      .eq("org_id", orgId)
      .eq("id", mappingId);
    if (error) throw error;
  }
}

function toModel(row: Record<string, unknown>): OrgTermMapping {
  return {
    id: row.id as string,
    org_id: row.org_id as string,
    canonical_field_id: row.canonical_field_id as string,
    section_type: row.section_type as string,
    match_mode: (row.match_mode as string) ?? "exact",
    match_value: (row.match_value as string) ?? "",
    source_system_mapping_id: (row.source_system_mapping_id as string) ?? null,
    vendor_name_pattern: (row.vendor_name_pattern as string) ?? null,
    priority: (row.priority as number) ?? 0,
    is_active: (row.is_active as boolean) ?? true,
    is_ignored: (row.is_ignored as boolean) ?? false,
    cast_options: (row.cast_options as Record<string, unknown>) ?? {},
    source: (row.source as string) ?? "admin",
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
