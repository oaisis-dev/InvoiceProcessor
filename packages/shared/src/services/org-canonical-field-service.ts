import type { OrgCanonicalField, SystemCanonicalField } from "../models.js";
import type { OrgCanonicalFieldRepository } from "../repositories/org/org-canonical-field-repo.js";
import type { SystemCanonicalFieldRepository } from "../repositories/system/system-canonical-field-repo.js";

export class OrgCanonicalFieldService {
  private readonly orgRepo: OrgCanonicalFieldRepository;
  private readonly sysRepo: SystemCanonicalFieldRepository;
  private readonly bump: ((orgId: string) => void | Promise<void>) | null;

  constructor(
    orgFieldRepo: OrgCanonicalFieldRepository,
    systemFieldRepo: SystemCanonicalFieldRepository,
    options?: { bumpConfigVersion?: ((orgId: string) => void | Promise<void>) | null },
  ) {
    this.orgRepo = orgFieldRepo;
    this.sysRepo = systemFieldRepo;
    this.bump = options?.bumpConfigVersion ?? null;
  }

  async listActive(orgId: string): Promise<OrgCanonicalField[]> {
    return this.orgRepo.listActive(orgId);
  }

  async listAll(orgId: string): Promise<OrgCanonicalField[]> {
    return this.orgRepo.listAll(orgId);
  }

  async getSystemFields(): Promise<SystemCanonicalField[]> {
    return this.sysRepo.listActive();
  }

  async ensureOrgField(
    orgId: string,
    systemFieldId: string,
  ): Promise<OrgCanonicalField> {
    const sysField = await this.sysRepo.getById(systemFieldId);
    if (!sysField) {
      throw new Error(`System field ${systemFieldId} not found`);
    }
    const existing = await this.orgRepo.findByKey(
      orgId,
      sysField.section_type,
      sysField.field_key,
    );
    if (existing) return existing;

    return this.orgRepo.create({
      org_id: orgId,
      source_system_field_id: systemFieldId,
      section_type: sysField.section_type,
      field_key: sysField.field_key,
      display_name: sysField.display_name,
      value_type_id: sysField.value_type_id,
      type_metadata: sysField.type_metadata,
      is_required: sysField.is_required,
      show_in_review: sysField.show_in_review,
      show_in_export: sysField.show_in_export,
      sort_order: sysField.sort_order,
    });
  }

  async createCustom(
    orgId: string,
    data: Record<string, unknown>,
  ): Promise<OrgCanonicalField> {
    data.org_id = orgId;
    const result = await this.orgRepo.create(data);
    await this.bumpVersion(orgId);
    return result;
  }

  async update(
    orgId: string,
    fieldId: string,
    data: Record<string, unknown>,
  ): Promise<OrgCanonicalField> {
    const result = await this.orgRepo.update(orgId, fieldId, data);
    await this.bumpVersion(orgId);
    return result;
  }

  async deactivate(
    orgId: string,
    fieldId: string,
  ): Promise<OrgCanonicalField> {
    const result = await this.orgRepo.update(orgId, fieldId, {
      is_active: false,
    });
    await this.bumpVersion(orgId);
    return result;
  }

  async delete(orgId: string, fieldId: string): Promise<void> {
    await this.orgRepo.delete(orgId, fieldId);
    await this.bumpVersion(orgId);
  }

  private async bumpVersion(orgId: string): Promise<void> {
    if (this.bump) {
      await this.bump(orgId);
    }
  }
}
