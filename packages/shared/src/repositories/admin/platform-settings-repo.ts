import type { SupabaseClientManager } from "../../db.js";

export class PlatformSettingsRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listAll(): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.db.client
      .from("platform_settings")
      .select("*")
      .order("key", { ascending: true });
    if (error) throw error;
    return (data ?? []) as Record<string, unknown>[];
  }

  async getByKey(key: string): Promise<Record<string, unknown> | null> {
    const { data, error } = await this.db.client
      .from("platform_settings")
      .select("*")
      .eq("key", key)
      .maybeSingle();
    if (error) throw error;
    return (data as Record<string, unknown>) ?? null;
  }

  async upsert(key: string, value: unknown, updatedBy?: string | null): Promise<void> {
    const payload: Record<string, unknown> = { key, value };
    if (updatedBy) {
      payload.updated_by = updatedBy;
    }
    const { error } = await this.db.client
      .from("platform_settings")
      .upsert(payload);
    if (error) throw error;
  }
}
