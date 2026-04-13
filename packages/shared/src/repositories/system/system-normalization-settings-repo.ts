import type { SupabaseClientManager } from "../../db.js";
import type { SystemNormalizationSetting } from "../../models.js";

const TABLE = "system_normalization_settings";

function ilikeMatch(value: string, pattern: string): boolean {
  const regex = "^" + pattern.replace(/%/g, ".*").replace(/[.*+?^${}()|[\]\\]/g, (m) =>
    m === ".*" ? ".*" : `\\${m}`
  ) + "$";
  // Simpler approach: escape everything except our wildcards
  let escaped = "";
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === "%") {
      escaped += ".*";
    } else {
      escaped += pattern[i]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp("^" + escaped + "$", "i").test(value);
}

export class SystemNormalizationSettingsRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listActive(): Promise<SystemNormalizationSetting[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("is_active", true);
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async matchVendor(vendorName: string): Promise<SystemNormalizationSetting[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("is_active", true);
    if (error) throw error;
    const results: SystemNormalizationSetting[] = [];
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      const pattern = (row.vendor_name_pattern as string) ?? "";
      if (ilikeMatch(vendorName, pattern)) {
        results.push(toModel(row));
      }
    }
    return results;
  }

  async create(payload: Record<string, unknown>): Promise<SystemNormalizationSetting> {
    const { data, error } = await this.db.client.from(TABLE).insert(payload).select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async update(settingId: string, payload: Record<string, unknown>): Promise<SystemNormalizationSetting> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", settingId)
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }
}

function toModel(row: Record<string, unknown>): SystemNormalizationSetting {
  return {
    id: row.id as string,
    vendor_name_pattern: row.vendor_name_pattern as string,
    setting_key: row.setting_key as string,
    value: row.value as string,
    promoted_by: (row.promoted_by as string) ?? null,
    promoted_from_signal: (row.promoted_from_signal as string) ?? null,
    is_active: (row.is_active as boolean) ?? true,
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
