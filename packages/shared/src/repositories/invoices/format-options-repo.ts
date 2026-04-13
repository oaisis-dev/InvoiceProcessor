import type { SupabaseClientManager } from "../../db.js";
import type { FormatOption } from "../../models.js";

const TABLE = "format_options";

export class FormatOptionsRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listBySettingKey(settingKey: string): Promise<FormatOption[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("setting_key", settingKey)
      .eq("is_active", true)
      .order("sort_order");
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async listAllActive(): Promise<FormatOption[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("is_active", true)
      .order("setting_key")
      .order("sort_order");
    if (error) throw error;
    return (data ?? []).map(toModel);
  }
}

function toModel(row: Record<string, unknown>): FormatOption {
  return {
    id: row.id as string,
    setting_key: row.setting_key as string,
    option_value: row.option_value as string,
    display_label: row.display_label as string,
    region_hint: (row.region_hint as string) ?? null,
    sort_order: (row.sort_order as number) ?? 0,
    is_active: (row.is_active as boolean) ?? true,
    created_at: (row.created_at as string) ?? null,
  };
}
