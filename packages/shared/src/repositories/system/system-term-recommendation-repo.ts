import type { SupabaseClientManager } from "../../db.js";
import type { SystemTermRecommendation } from "../../models.js";

const TABLE = "system_term_recommendations";

export class SystemTermRecommendationRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listPending(): Promise<SystemTermRecommendation[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("status", "pending")
      .order("org_count", { ascending: false });
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async getById(recId: string): Promise<SystemTermRecommendation | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("id", recId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async findExisting(rawLabel: string, sectionType: string): Promise<SystemTermRecommendation | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("raw_label", rawLabel)
      .eq("section_type", sectionType)
      .eq("status", "pending")
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async create(payload: Record<string, unknown>): Promise<SystemTermRecommendation> {
    const { data, error } = await this.db.client.from(TABLE).insert(payload).select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async update(recId: string, payload: Record<string, unknown>): Promise<SystemTermRecommendation> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", recId)
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }
}

function toModel(row: Record<string, unknown>): SystemTermRecommendation {
  return {
    id: row.id as string,
    raw_label: row.raw_label as string,
    section_type: row.section_type as string,
    vendor_name_pattern: (row.vendor_name_pattern as string) ?? null,
    suggested_field_key: (row.suggested_field_key as string) ?? null,
    org_count: (row.org_count as number) ?? 1,
    total_occurrences: (row.total_occurrences as number) ?? 1,
    status: (row.status as string) ?? "pending",
    promoted_to_id: (row.promoted_to_id as string) ?? null,
    reviewed_by: (row.reviewed_by as string) ?? null,
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
