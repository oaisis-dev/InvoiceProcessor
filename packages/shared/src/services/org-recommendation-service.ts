import type { OrgCategoryRecommendation, OrgTermRecommendation } from "../models.js";
import type { OrgCategoryRecommendationRepository } from "../repositories/org/org-category-recommendation-repo.js";
import type { OrgTermRecommendationRepository } from "../repositories/org/org-term-recommendation-repo.js";

export class OrgRecommendationService {
  constructor(
    private readonly termRepo: OrgTermRecommendationRepository,
    private readonly catRepo: OrgCategoryRecommendationRepository,
  ) {}

  async listPendingTerms(orgId: string): Promise<OrgTermRecommendation[]> {
    return this.termRepo.listPending(orgId);
  }

  async getTerm(orgId: string, recId: string): Promise<OrgTermRecommendation | null> {
    return this.termRepo.getById(orgId, recId);
  }

  async createTermRecommendation(orgId: string, data: Record<string, unknown>): Promise<OrgTermRecommendation> {
    const existing = await this.termRepo.findExisting(
      orgId,
      data.raw_label as string,
      data.section_type as string,
      (data.recommendation_type as string) ?? "field_mapping",
    );
    if (existing) {
      await this.termRepo.incrementCount(orgId, existing.id);
      if (data.sample_invoice_id) {
        await this.termRepo.update(orgId, existing.id, {
          sample_invoice_id: data.sample_invoice_id,
        });
      }
      return existing;
    }
    data.org_id = orgId;
    return this.termRepo.create(data);
  }

  async resolveTerm(orgId: string, recId: string, mappingId: string): Promise<OrgTermRecommendation> {
    return this.termRepo.update(orgId, recId, {
      status: "resolved",
      resolved_mapping_id: mappingId,
    });
  }

  async dismissTerm(orgId: string, recId: string): Promise<OrgTermRecommendation> {
    return this.termRepo.update(orgId, recId, { status: "dismissed" });
  }

  async listPendingCategories(orgId: string): Promise<OrgCategoryRecommendation[]> {
    return this.catRepo.listPending(orgId);
  }

  async getCategory(orgId: string, recId: string): Promise<OrgCategoryRecommendation | null> {
    return this.catRepo.getById(orgId, recId);
  }

  async createCategoryRecommendation(orgId: string, data: Record<string, unknown>): Promise<OrgCategoryRecommendation> {
    const existing = await this.catRepo.findExisting(orgId, data.raw_description as string);
    if (existing) {
      await this.catRepo.incrementCount(orgId, existing.id);
      if (data.sample_invoice_id) {
        await this.catRepo.update(orgId, existing.id, {
          sample_invoice_id: data.sample_invoice_id,
        });
      }
      return existing;
    }
    data.org_id = orgId;
    return this.catRepo.create(data);
  }

  async resolveCategory(orgId: string, recId: string, ruleId: string): Promise<OrgCategoryRecommendation> {
    return this.catRepo.update(orgId, recId, {
      status: "resolved",
      resolved_rule_id: ruleId,
    });
  }

  async dismissCategory(orgId: string, recId: string): Promise<OrgCategoryRecommendation> {
    return this.catRepo.update(orgId, recId, { status: "dismissed" });
  }
}
