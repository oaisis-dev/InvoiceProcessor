import type { SupabaseClientManager } from "../../db.js";
import type { OrgCategory } from "../../models.js";

const TABLE = "org_categories";

export class OrgCategoryRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listActive(orgId: string): Promise<OrgCategory[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .order("sort_order");
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async listAll(orgId: string): Promise<OrgCategory[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .order("sort_order");
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async getById(orgId: string, categoryId: string): Promise<OrgCategory | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("id", categoryId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async findByCode(orgId: string, code: string): Promise<OrgCategory | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .ilike("code", code)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async create(payload: Record<string, unknown>): Promise<OrgCategory> {
    const { data, error } = await this.db.client.from(TABLE).insert(payload).select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async update(orgId: string, categoryId: string, payload: Record<string, unknown>): Promise<OrgCategory> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("org_id", orgId)
      .eq("id", categoryId)
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async delete(orgId: string, categoryId: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .delete()
      .eq("org_id", orgId)
      .eq("id", categoryId);
    if (error) throw error;
  }
}

function toModel(row: Record<string, unknown>): OrgCategory {
  return {
    id: row.id as string,
    org_id: row.org_id as string,
    code: row.code as string,
    display_name: row.display_name as string,
    source_system_category_id: (row.source_system_category_id as string) ?? null,
    description: (row.description as string) ?? null,
    default_account: (row.default_account as number) ?? null,
    default_sub_account: (row.default_sub_account as number) ?? null,
    sort_order: (row.sort_order as number) ?? 0,
    is_active: (row.is_active as boolean) ?? true,
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
