import type { FormatOption } from "../models.js";
import type { FormatOptionsRepository } from "../repositories/invoices/format-options-repo.js";

export class FormatOptionsService {
  constructor(private readonly repo: FormatOptionsRepository) {}

  async listByKey(settingKey: string): Promise<FormatOption[]> {
    return this.repo.listBySettingKey(settingKey);
  }

  async listAll(): Promise<FormatOption[]> {
    return this.repo.listAllActive();
  }

  async getGrouped(): Promise<Record<string, FormatOption[]>> {
    const allOptions = await this.repo.listAllActive();
    const grouped: Record<string, FormatOption[]> = {};
    for (const opt of allOptions) {
      if (!grouped[opt.setting_key]) {
        grouped[opt.setting_key] = [];
      }
      grouped[opt.setting_key]!.push(opt);
    }
    return grouped;
  }
}
