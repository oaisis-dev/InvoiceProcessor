import type { SupabaseClientManager } from "../../db.js";
import type { SystemCategoryRule } from "../../models.js";

const TABLE = "system_category_rules";

export class SystemCategoryRuleRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listActive(): Promise<SystemCategoryRule[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("is_active", true)
      .order("priority", { ascending: false });
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async getById(ruleId: string): Promise<SystemCategoryRule | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("id", ruleId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async create(payload: Record<string, unknown>): Promise<SystemCategoryRule> {
    const { data, error } = await this.db.client.from(TABLE).insert(payload).select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async update(ruleId: string, payload: Record<string, unknown>): Promise<SystemCategoryRule> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", ruleId)
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }
}

function toModel(row: Record<string, unknown>): SystemCategoryRule {
  return {
    id: row.id as string,
    category_id: row.category_id as string,
    match_mode: (row.match_mode as string) ?? "contains",
    match_source: (row.match_source as string) ?? "description",
    match_value: (row.match_value as string) ?? "",
    vendor_name_pattern: (row.vendor_name_pattern as string) ?? null,
    priority: (row.priority as number) ?? 0,
    is_active: (row.is_active as boolean) ?? true,
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
