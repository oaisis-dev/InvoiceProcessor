import type { SupabaseClientManager } from "../../db.js";
import type { CanonicalValueType } from "../../models.js";

const TABLE = "canonical_value_types";

export class ValueTypeRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listActive(): Promise<CanonicalValueType[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("is_active", true)
      .order("code");
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async getById(typeId: string): Promise<CanonicalValueType | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("id", typeId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async getByCode(code: string): Promise<CanonicalValueType | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("code", code)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }
}

function toModel(row: Record<string, unknown>): CanonicalValueType {
  return {
    id: row.id as string,
    code: row.code as string,
    display_name: row.display_name as string,
    base_kind: row.base_kind as string,
    parse_hint: (row.parse_hint as Record<string, unknown>) ?? {},
    display_format: (row.display_format as Record<string, unknown>) ?? {},
    validation_rules: (row.validation_rules as Record<string, unknown>) ?? {},
    input_widget: (row.input_widget as string) ?? "text",
    is_active: (row.is_active as boolean) ?? true,
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
