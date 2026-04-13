import type {
  SystemCanonicalField,
  SystemCategory,
  SystemCategoryRule,
  SystemNormalizationSetting,
  SystemTermMapping,
} from "../models.js";
import type { SystemCanonicalFieldRepository } from "../repositories/system/system-canonical-field-repo.js";
import type { SystemCategoryRepository } from "../repositories/system/system-category-repo.js";
import type { SystemCategoryRuleRepository } from "../repositories/system/system-category-rule-repo.js";
import type { SystemNormalizationSettingsRepository } from "../repositories/system/system-normalization-settings-repo.js";
import type { SystemTermMappingRepository } from "../repositories/system/system-term-mapping-repo.js";

export class SystemConfigService {
  constructor(
    private readonly fieldRepo: SystemCanonicalFieldRepository,
    private readonly mappingRepo: SystemTermMappingRepository,
    private readonly catRepo: SystemCategoryRepository,
    private readonly ruleRepo: SystemCategoryRuleRepository,
    private readonly settingsRepo: SystemNormalizationSettingsRepository,
  ) {}

  // -- Fields --
  async listFields(): Promise<SystemCanonicalField[]> {
    return this.fieldRepo.listActive();
  }
  async createField(data: Record<string, unknown>): Promise<SystemCanonicalField> {
    return this.fieldRepo.create(data);
  }
  async updateField(fieldId: string, data: Record<string, unknown>): Promise<SystemCanonicalField> {
    return this.fieldRepo.update(fieldId, data);
  }

  // -- Mappings --
  async listMappings(): Promise<SystemTermMapping[]> {
    return this.mappingRepo.listActive();
  }
  async createMapping(data: Record<string, unknown>): Promise<SystemTermMapping> {
    return this.mappingRepo.create(data);
  }
  async updateMapping(mappingId: string, data: Record<string, unknown>): Promise<SystemTermMapping> {
    return this.mappingRepo.update(mappingId, data);
  }

  // -- Categories --
  async listCategories(): Promise<SystemCategory[]> {
    return this.catRepo.listActive();
  }
  async createCategory(data: Record<string, unknown>): Promise<SystemCategory> {
    return this.catRepo.create(data);
  }
  async updateCategory(categoryId: string, data: Record<string, unknown>): Promise<SystemCategory> {
    return this.catRepo.update(categoryId, data);
  }

  // -- Category rules --
  async listRules(): Promise<SystemCategoryRule[]> {
    return this.ruleRepo.listActive();
  }
  async createRule(data: Record<string, unknown>): Promise<SystemCategoryRule> {
    return this.ruleRepo.create(data);
  }
  async updateRule(ruleId: string, data: Record<string, unknown>): Promise<SystemCategoryRule> {
    return this.ruleRepo.update(ruleId, data);
  }

  // -- Normalization settings --
  async listSettings(): Promise<SystemNormalizationSetting[]> {
    return this.settingsRepo.listActive();
  }
  async createSetting(data: Record<string, unknown>): Promise<SystemNormalizationSetting> {
    return this.settingsRepo.create(data);
  }
  async updateSetting(settingId: string, data: Record<string, unknown>): Promise<SystemNormalizationSetting> {
    return this.settingsRepo.update(settingId, data);
  }
}
