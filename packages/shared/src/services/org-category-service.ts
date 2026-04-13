import type { OrgCategory, OrgCategoryRule, SystemCategory } from "../models.js";
import type { OrgCategoryRepository } from "../repositories/org/org-category-repo.js";
import type { OrgCategoryRuleRepository } from "../repositories/org/org-category-rule-repo.js";
import type { SystemCategoryRepository } from "../repositories/system/system-category-repo.js";

export class OrgCategoryService {
  private readonly catRepo: OrgCategoryRepository;
  private readonly ruleRepo: OrgCategoryRuleRepository;
  private readonly sysRepo: SystemCategoryRepository;
  private readonly bump: ((orgId: string) => void | Promise<void>) | null;

  constructor(
    categoryRepo: OrgCategoryRepository,
    ruleRepo: OrgCategoryRuleRepository,
    systemCategoryRepo: SystemCategoryRepository,
    options?: { bumpConfigVersion?: ((orgId: string) => void | Promise<void>) | null },
  ) {
    this.catRepo = categoryRepo;
    this.ruleRepo = ruleRepo;
    this.sysRepo = systemCategoryRepo;
    this.bump = options?.bumpConfigVersion ?? null;
  }

  async listActiveCategories(orgId: string): Promise<OrgCategory[]> {
    return this.catRepo.listActive(orgId);
  }

  async getSystemCategories(): Promise<SystemCategory[]> {
    return this.sysRepo.listActive();
  }

  async ensureOrgCategory(orgId: string, systemCategoryId: string): Promise<OrgCategory> {
    const sysCat = await this.sysRepo.getById(systemCategoryId);
    if (!sysCat) throw new Error(`System category ${systemCategoryId} not found`);
    const existing = await this.catRepo.findByCode(orgId, sysCat.code);
    if (existing) return existing;
    return this.catRepo.create({
      org_id: orgId,
      source_system_category_id: systemCategoryId,
      code: sysCat.code,
      display_name: sysCat.display_name,
      description: sysCat.description,
      default_account: sysCat.default_account,
      default_sub_account: sysCat.default_sub_account,
      sort_order: sysCat.sort_order,
    });
  }

  async createCategory(orgId: string, data: Record<string, unknown>): Promise<OrgCategory> {
    data.org_id = orgId;
    const result = await this.catRepo.create(data);
    await this.bumpVersion(orgId);
    return result;
  }

  async updateCategory(orgId: string, categoryId: string, data: Record<string, unknown>): Promise<OrgCategory> {
    const result = await this.catRepo.update(orgId, categoryId, data);
    await this.bumpVersion(orgId);
    return result;
  }

  async deleteCategory(orgId: string, categoryId: string): Promise<void> {
    await this.catRepo.delete(orgId, categoryId);
    await this.bumpVersion(orgId);
  }

  async listActiveRules(orgId: string): Promise<OrgCategoryRule[]> {
    return this.ruleRepo.listActive(orgId);
  }

  async createRule(
    orgId: string,
    data: Record<string, unknown>,
    systemCategoryId?: string | null,
  ): Promise<OrgCategoryRule> {
    if (systemCategoryId) {
      const orgCat = await this.ensureOrgCategory(orgId, systemCategoryId);
      data.category_id = orgCat.id;
    }
    data.org_id = orgId;
    const result = await this.ruleRepo.create(data);
    await this.bumpVersion(orgId);
    return result;
  }

  async updateRule(orgId: string, ruleId: string, data: Record<string, unknown>): Promise<OrgCategoryRule> {
    const result = await this.ruleRepo.update(orgId, ruleId, data);
    await this.bumpVersion(orgId);
    return result;
  }

  async deleteRule(orgId: string, ruleId: string): Promise<void> {
    await this.ruleRepo.delete(orgId, ruleId);
    await this.bumpVersion(orgId);
  }

  private async bumpVersion(orgId: string): Promise<void> {
    if (this.bump) await this.bump(orgId);
  }
}
