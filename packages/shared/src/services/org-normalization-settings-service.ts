import type { OrgNormalizationSetting } from "../models.js";
import type { OrgNormalizationSettingsRepository } from "../repositories/org/org-normalization-settings-repo.js";

const REBUILD_KEYS = new Set([
  "currency_code",
  "date_input_format",
  "decimal_separator",
  "thousands_separator",
]);

export class OrgNormalizationSettingsService {
  private readonly repo: OrgNormalizationSettingsRepository;
  private readonly bump: ((orgId: string) => void | Promise<void>) | null;

  constructor(
    settingsRepo: OrgNormalizationSettingsRepository,
    options?: { bumpConfigVersion?: ((orgId: string) => void | Promise<void>) | null },
  ) {
    this.repo = settingsRepo;
    this.bump = options?.bumpConfigVersion ?? null;
  }

  async listOrgDefaults(orgId: string): Promise<OrgNormalizationSetting[]> {
    return this.repo.listOrgDefaults(orgId);
  }

  async listVendorOverrides(orgId: string, vendorNamePattern: string): Promise<OrgNormalizationSetting[]> {
    return this.repo.listVendorOverrides(orgId, vendorNamePattern);
  }

  async listAll(orgId: string): Promise<OrgNormalizationSetting[]> {
    return this.repo.listAll(orgId);
  }

  async create(orgId: string, data: Record<string, unknown>): Promise<OrgNormalizationSetting> {
    data.org_id = orgId;

    // The table has a unique constraint on
    // (org_id, COALESCE(vendor_name_pattern, ''), setting_key) so re-posting the
    // same key would otherwise raise a 23505. Look up the existing row first
    // and update it in place; otherwise insert. Avoids relying on PostgREST's
    // onConflict target matching the expression index.
    const settingKey = data.setting_key as string;
    const vendorNamePattern = (data.vendor_name_pattern as string | null | undefined) ?? null;
    const existing = await this.repo.findByScopeKey(orgId, vendorNamePattern, settingKey);

    let result: OrgNormalizationSetting;
    if (existing) {
      result = await this.repo.update(orgId, existing.id, data);
    } else {
      result = await this.repo.create(data);
    }

    if (REBUILD_KEYS.has(settingKey)) {
      await this.bumpVersion(orgId);
    }
    return result;
  }

  async update(orgId: string, settingId: string, data: Record<string, unknown>): Promise<OrgNormalizationSetting> {
    const result = await this.repo.update(orgId, settingId, data);
    const setting = await this.repo.getById(orgId, settingId);
    if (setting && REBUILD_KEYS.has(setting.setting_key)) {
      await this.bumpVersion(orgId);
    }
    return result;
  }

  async delete(orgId: string, settingId: string): Promise<void> {
    const setting = await this.repo.getById(orgId, settingId);
    await this.repo.delete(orgId, settingId);
    if (setting && REBUILD_KEYS.has(setting.setting_key)) {
      await this.bumpVersion(orgId);
    }
  }

  private async bumpVersion(orgId: string): Promise<void> {
    if (this.bump) await this.bump(orgId);
  }
}
