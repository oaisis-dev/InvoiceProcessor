import type { SystemCategoryRecommendation, SystemTermRecommendation } from "../models.js";
import type { SystemCategoryRecommendationRepository } from "../repositories/system/system-category-recommendation-repo.js";
import type { SystemTermRecommendationRepository } from "../repositories/system/system-term-recommendation-repo.js";

export class SystemRecommendationService {
  constructor(
    private readonly termRepo: SystemTermRecommendationRepository,
    private readonly catRepo: SystemCategoryRecommendationRepository,
  ) {}

  async onOrgTermMappingCreated(
    rawLabel: string,
    sectionType: string,
    suggestedFieldKey: string,
    vendorNamePattern?: string | null,
  ): Promise<SystemTermRecommendation> {
    const existing = await this.termRepo.findExisting(rawLabel, sectionType);
    if (existing) {
      await this.termRepo.update(existing.id, {
        org_count: existing.org_count + 1,
        total_occurrences: existing.total_occurrences + 1,
      });
      return existing;
    }
    return this.termRepo.create({
      raw_label: rawLabel,
      section_type: sectionType,
      vendor_name_pattern: vendorNamePattern ?? null,
      suggested_field_key: suggestedFieldKey,
    });
  }

  async onOrgCategoryRuleCreated(
    rawDescription: string,
    suggestedCategoryCode: string,
    vendorNamePattern?: string | null,
  ): Promise<SystemCategoryRecommendation> {
    const existing = await this.catRepo.findExisting(rawDescription);
    if (existing) {
      await this.catRepo.update(existing.id, {
        org_count: existing.org_count + 1,
        total_occurrences: existing.total_occurrences + 1,
      });
      return existing;
    }
    return this.catRepo.create({
      raw_description: rawDescription,
      vendor_name_pattern: vendorNamePattern ?? null,
      suggested_category_code: suggestedCategoryCode,
    });
  }

  async listPendingTerms(): Promise<SystemTermRecommendation[]> {
    return this.termRepo.listPending();
  }

  async listPendingCategories(): Promise<SystemCategoryRecommendation[]> {
    return this.catRepo.listPending();
  }

  async promoteTerm(recId: string, promotedToId: string, reviewedBy: string): Promise<SystemTermRecommendation> {
    return this.termRepo.update(recId, {
      status: "promoted",
      promoted_to_id: promotedToId,
      reviewed_by: reviewedBy,
    });
  }

  async dismissTerm(recId: string, reviewedBy: string): Promise<SystemTermRecommendation> {
    return this.termRepo.update(recId, {
      status: "dismissed",
      reviewed_by: reviewedBy,
    });
  }

  async promoteCategory(recId: string, promotedToId: string, reviewedBy: string): Promise<SystemCategoryRecommendation> {
    return this.catRepo.update(recId, {
      status: "promoted",
      promoted_to_id: promotedToId,
      reviewed_by: reviewedBy,
    });
  }

  async dismissCategory(recId: string, reviewedBy: string): Promise<SystemCategoryRecommendation> {
    return this.catRepo.update(recId, {
      status: "dismissed",
      reviewed_by: reviewedBy,
    });
  }
}
