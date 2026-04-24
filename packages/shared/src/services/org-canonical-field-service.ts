import type { OrgCanonicalField, SystemCanonicalField } from "../models.js";
import type { OrgCanonicalFieldRepository } from "../repositories/org/org-canonical-field-repo.js";
import type { SystemCanonicalFieldRepository } from "../repositories/system/system-canonical-field-repo.js";
import type { OrgSectionService } from "./org-section-service.js";

/**
 * Phase 5c: thrown when createCustom receives a section_type that doesn't
 * match any row in org_sections (system or custom). Route layer translates
 * to HTTP 400 {error: "unknown_section", section_type}. Prevents a bad
 * section_type from slipping past the relaxed DB CHECK.
 */
export class UnknownSectionError extends Error {
  constructor(readonly orgId: string, readonly sectionType: string) {
    super(
      `Unknown section '${sectionType}' for org ${orgId}. Create the section ` +
        `via POST /api/org/sections first, or use one of the seeded system ` +
        `sections (header / summary / line_item).`,
    );
    this.name = "UnknownSectionError";
  }
}

/**
 * Phase 0b/5b: the flat `normalized_document.details` storage shape requires
 * `field_key` to be unique per org across all non-line-item sections. A caller
 * trying to create a `summary.total_amount` when `header.total_amount` already
 * exists (or vice versa) would produce a JSONB-key collision at normalise time,
 * so we reject it up front with a typed error the route layer translates to 409.
 *
 * Same-section same-field_key collisions fall back to idempotent return-existing
 * (migration 0032's per-section unique index guarantees one row at most).
 */
export class FieldKeyConflictError extends Error {
  constructor(
    readonly orgId: string,
    readonly fieldKey: string,
    readonly attemptedSection: string,
    readonly conflictingField: OrgCanonicalField,
  ) {
    super(
      `field_key '${fieldKey}' already exists in section '${conflictingField.section_type}' ` +
        `for org ${orgId}; cannot also create in section '${attemptedSection}'`,
    );
    this.name = "FieldKeyConflictError";
  }
}

export class OrgCanonicalFieldService {
  private readonly orgRepo: OrgCanonicalFieldRepository;
  private readonly sysRepo: SystemCanonicalFieldRepository;
  private readonly sectionSvc: OrgSectionService | null;
  private readonly bump: ((orgId: string) => void | Promise<void>) | null;

  constructor(
    orgFieldRepo: OrgCanonicalFieldRepository,
    systemFieldRepo: SystemCanonicalFieldRepository,
    options?: {
      bumpConfigVersion?: ((orgId: string) => void | Promise<void>) | null;
      /** Phase 5c — when wired, createCustom validates section_type against
       *  the org's org_sections registry. Optional so legacy DI paths that
       *  haven't been rebuilt yet keep working. */
      sectionService?: OrgSectionService | null;
    },
  ) {
    this.orgRepo = orgFieldRepo;
    this.sysRepo = systemFieldRepo;
    this.sectionSvc = options?.sectionService ?? null;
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

    const sectionType = (data.section_type as string | undefined)?.toLowerCase();
    const fieldKey = data.field_key as string | undefined;

    if (sectionType && fieldKey) {
      // Phase 5c — validate section_type against the org's org_sections
      // registry. Unknown keys get rejected with a typed 400 rather than
      // slipping through now that the DB CHECK has been relaxed.
      if (this.sectionSvc) {
        const section = await this.sectionSvc.findByKey(orgId, sectionType);
        if (!section || !section.is_active) {
          throw new UnknownSectionError(orgId, sectionType);
        }
      }

      // Idempotent retry: same-section same-field_key → return the existing row.
      const sameSection = await this.orgRepo.findByKey(
        orgId,
        sectionType,
        fieldKey,
      );
      if (sameSection) return sameSection;

      // Cross-section conflict (non-line-item only): reject before the DB's
      // partial unique index fires a raw 23505 that the route can't interpret.
      if (sectionType !== "line_item") {
        const conflicting = await this.findConflictingNonLineItemField(
          orgId,
          fieldKey,
          sectionType,
        );
        if (conflicting) {
          throw new FieldKeyConflictError(
            orgId,
            fieldKey,
            sectionType,
            conflicting,
          );
        }
      }
    }

    const result = await this.orgRepo.create(data);
    await this.bumpVersion(orgId);
    return result;
  }

  /** Scan org fields for any non-line-item row matching field_key (case-insensitive). */
  private async findConflictingNonLineItemField(
    orgId: string,
    fieldKey: string,
    excludeSection: string,
  ): Promise<OrgCanonicalField | null> {
    const target = fieldKey.toLowerCase();
    const allOrgFields = await this.orgRepo.listAll(orgId);
    for (const f of allOrgFields) {
      if (f.section_type === "line_item") continue;
      if (f.section_type === excludeSection) continue;
      if (f.field_key.toLowerCase() === target) return f;
    }
    return null;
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
