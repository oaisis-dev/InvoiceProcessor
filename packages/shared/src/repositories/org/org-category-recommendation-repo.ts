import type { SupabaseClientManager } from "../../db.js";
import type { OrgCategoryRecommendation } from "../../models.js";

const TABLE = "org_category_recommendations";

export class OrgCategoryRecommendationRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listPending(orgId: string): Promise<OrgCategoryRecommendation[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("status", "pending")
      .order("occurrence_count", { ascending: false });
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async listAll(orgId: string): Promise<OrgCategoryRecommendation[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async getById(orgId: string, recId: string): Promise<OrgCategoryRecommendation | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("id", recId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async findExisting(orgId: string, rawDescription: string): Promise<OrgCategoryRecommendation | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("raw_description", rawDescription)
      .eq("status", "pending")
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async create(payload: Record<string, unknown>): Promise<OrgCategoryRecommendation> {
    const { data, error } = await this.db.client.from(TABLE).insert(payload).select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async update(orgId: string, recId: string, payload: Record<string, unknown>): Promise<OrgCategoryRecommendation> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("org_id", orgId)
      .eq("id", recId)
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async incrementCount(orgId: string, recId: string): Promise<void> {
    const rec = await this.getById(orgId, recId);
    if (rec) {
      const { error } = await this.db.client
        .from(TABLE)
        .update({ occurrence_count: rec.occurrence_count + 1 })
        .eq("org_id", orgId)
        .eq("id", recId);
      if (error) throw error;
    }
  }
}

function toModel(row: Record<string, unknown>): OrgCategoryRecommendation {
  return {
    id: row.id as string,
    org_id: row.org_id as string,
    raw_description: row.raw_description as string,
    vendor_name: (row.vendor_name as string) ?? null,
    suggested_category_code: (row.suggested_category_code as string) ?? null,
    occurrence_count: (row.occurrence_count as number) ?? 1,
    sample_invoice_id: (row.sample_invoice_id as string) ?? null,
    status: (row.status as string) ?? "pending",
    resolved_rule_id: (row.resolved_rule_id as string) ?? null,
    source: (row.source as string) ?? "pipeline",
    context: (row.context as Record<string, unknown>) ?? {},
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
