import type { OrgTermMapping } from "../models.js";
import type { OrgTermMappingRepository } from "../repositories/org/org-term-mapping-repo.js";
import type { OrgCanonicalFieldService } from "./org-canonical-field-service.js";

export class OrgTermMappingService {
  private readonly repo: OrgTermMappingRepository;
  private readonly fieldSvc: OrgCanonicalFieldService;
  private readonly bump: ((orgId: string) => void | Promise<void>) | null;

  constructor(
    mappingRepo: OrgTermMappingRepository,
    fieldService: OrgCanonicalFieldService,
    options?: { bumpConfigVersion?: ((orgId: string) => void | Promise<void>) | null },
  ) {
    this.repo = mappingRepo;
    this.fieldSvc = fieldService;
    this.bump = options?.bumpConfigVersion ?? null;
  }

  async listActive(orgId: string): Promise<OrgTermMapping[]> {
    return this.repo.listActive(orgId);
  }

  async listAll(orgId: string): Promise<OrgTermMapping[]> {
    return this.repo.listAll(orgId);
  }

  async get(orgId: string, mappingId: string): Promise<OrgTermMapping | null> {
    return this.repo.getById(orgId, mappingId);
  }

  async create(
    orgId: string,
    data: Record<string, unknown>,
    systemFieldId?: string | null,
  ): Promise<OrgTermMapping> {
    if (systemFieldId) {
      const orgField = await this.fieldSvc.ensureOrgField(orgId, systemFieldId);
      data.canonical_field_id = orgField.id;
    }
    data.org_id = orgId;
    const result = await this.repo.create(data);
    await this.bumpVersion(orgId);
    return result;
  }

  async update(orgId: string, mappingId: string, data: Record<string, unknown>): Promise<OrgTermMapping> {
    const result = await this.repo.update(orgId, mappingId, data);
    await this.bumpVersion(orgId);
    return result;
  }

  async delete(orgId: string, mappingId: string): Promise<void> {
    await this.repo.delete(orgId, mappingId);
    await this.bumpVersion(orgId);
  }

  private async bumpVersion(orgId: string): Promise<void> {
    if (this.bump) await this.bump(orgId);
  }
}
