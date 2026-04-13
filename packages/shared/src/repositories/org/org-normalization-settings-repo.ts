import type { SupabaseClientManager } from "../../db.js";
import type { OrgNormalizationSetting } from "../../models.js";

const TABLE = "org_normalization_settings";

export class OrgNormalizationSettingsRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listOrgDefaults(orgId: string): Promise<OrgNormalizationSetting[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .is("vendor_name_pattern", null);
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async listVendorOverrides(orgId: string, vendorNamePattern: string): Promise<OrgNormalizationSetting[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("vendor_name_pattern", vendorNamePattern);
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async listAllVendorOverrides(orgId: string): Promise<OrgNormalizationSetting[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .not("vendor_name_pattern", "is", null);
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async listAll(orgId: string): Promise<OrgNormalizationSetting[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId);
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async findByScopeKey(
    orgId: string,
    vendorNamePattern: string | null,
    settingKey: string,
  ): Promise<OrgNormalizationSetting | null> {
    let query = this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("setting_key", settingKey);
    query = vendorNamePattern === null
      ? query.is("vendor_name_pattern", null)
      : query.eq("vendor_name_pattern", vendorNamePattern);
    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async getById(orgId: string, settingId: string): Promise<OrgNormalizationSetting | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("id", settingId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async upsert(payload: Record<string, unknown>): Promise<OrgNormalizationSetting> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .upsert(payload, { onConflict: "org_id,vendor_name_pattern,setting_key" })
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async create(payload: Record<string, unknown>): Promise<OrgNormalizationSetting> {
    const { data, error } = await this.db.client.from(TABLE).insert(payload).select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async update(orgId: string, settingId: string, payload: Record<string, unknown>): Promise<OrgNormalizationSetting> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("org_id", orgId)
      .eq("id", settingId)
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async delete(orgId: string, settingId: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .delete()
      .eq("org_id", orgId)
      .eq("id", settingId);
    if (error) throw error;
  }

  async getOrgConfigVersion(orgId: string): Promise<number> {
    const { data, error } = await this.db.client
      .from("organizations")
      .select("normalization_config_version")
      .eq("id", orgId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return 0;
    return Number((data as Record<string, unknown>).normalization_config_version ?? 0);
  }
}

function toModel(row: Record<string, unknown>): OrgNormalizationSetting {
  return {
    id: row.id as string,
    org_id: row.org_id as string,
    setting_key: row.setting_key as string,
    value: row.value as string,
    vendor_name_pattern: (row.vendor_name_pattern as string) ?? null,
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
