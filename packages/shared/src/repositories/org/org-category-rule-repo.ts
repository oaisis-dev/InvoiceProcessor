import type { SupabaseClientManager } from "../../db.js";
import type { OrgCategoryRule } from "../../models.js";

const TABLE = "org_category_rules";

export class OrgCategoryRuleRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listActive(orgId: string): Promise<OrgCategoryRule[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .order("priority", { ascending: false });
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async listAll(orgId: string): Promise<OrgCategoryRule[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .order("priority", { ascending: false });
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async getById(orgId: string, ruleId: string): Promise<OrgCategoryRule | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("id", ruleId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async create(payload: Record<string, unknown>): Promise<OrgCategoryRule> {
    const { data, error } = await this.db.client.from(TABLE).insert(payload).select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async update(orgId: string, ruleId: string, payload: Record<string, unknown>): Promise<OrgCategoryRule> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("org_id", orgId)
      .eq("id", ruleId)
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async delete(orgId: string, ruleId: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .delete()
      .eq("org_id", orgId)
      .eq("id", ruleId);
    if (error) throw error;
  }
}

function toModel(row: Record<string, unknown>): OrgCategoryRule {
  return {
    id: row.id as string,
    org_id: row.org_id as string,
    category_id: row.category_id as string,
    match_mode: (row.match_mode as string) ?? "contains",
    match_source: (row.match_source as string) ?? "description",
    match_value: (row.match_value as string) ?? "",
    source_system_rule_id: (row.source_system_rule_id as string) ?? null,
    vendor_name_pattern: (row.vendor_name_pattern as string) ?? null,
    priority: (row.priority as number) ?? 0,
    is_active: (row.is_active as boolean) ?? true,
    source: (row.source as string) ?? "admin",
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
