import type { SupabaseClientManager } from "../../db.js";
import type { SystemCategory } from "../../models.js";

const TABLE = "system_categories";

export class SystemCategoryRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listActive(): Promise<SystemCategory[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("is_active", true)
      .order("sort_order");
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async getById(categoryId: string): Promise<SystemCategory | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("id", categoryId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async getByCode(code: string): Promise<SystemCategory | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("code", code)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async create(payload: Record<string, unknown>): Promise<SystemCategory> {
    const { data, error } = await this.db.client.from(TABLE).insert(payload).select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async update(categoryId: string, payload: Record<string, unknown>): Promise<SystemCategory> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", categoryId)
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }
}

function toModel(row: Record<string, unknown>): SystemCategory {
  return {
    id: row.id as string,
    code: row.code as string,
    display_name: row.display_name as string,
    description: (row.description as string) ?? null,
    default_account: (row.default_account as number) ?? null,
    default_sub_account: (row.default_sub_account as number) ?? null,
    sort_order: (row.sort_order as number) ?? 0,
    is_active: (row.is_active as boolean) ?? true,
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
