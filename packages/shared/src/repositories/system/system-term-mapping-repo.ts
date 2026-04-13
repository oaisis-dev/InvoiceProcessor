import type { SupabaseClientManager } from "../../db.js";
import type { SystemTermMapping } from "../../models.js";

const TABLE = "system_term_mappings";

export class SystemTermMappingRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listActive(): Promise<SystemTermMapping[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("is_active", true)
      .order("priority", { ascending: false });
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async getById(mappingId: string): Promise<SystemTermMapping | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("id", mappingId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async create(payload: Record<string, unknown>): Promise<SystemTermMapping> {
    const { data, error } = await this.db.client.from(TABLE).insert(payload).select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async update(mappingId: string, payload: Record<string, unknown>): Promise<SystemTermMapping> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", mappingId)
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }
}

function toModel(row: Record<string, unknown>): SystemTermMapping {
  return {
    id: row.id as string,
    canonical_field_id: row.canonical_field_id as string,
    section_type: row.section_type as string,
    match_mode: (row.match_mode as string) ?? "exact",
    match_value: (row.match_value as string) ?? "",
    vendor_name_pattern: (row.vendor_name_pattern as string) ?? null,
    priority: (row.priority as number) ?? 0,
    is_active: (row.is_active as boolean) ?? true,
    is_ignored: (row.is_ignored as boolean) ?? false,
    cast_options: (row.cast_options as Record<string, unknown>) ?? {},
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
