import type { OrgSection } from "../models.js";
import type { OrgSectionRepository } from "../repositories/org/org-section-repo.js";

/**
 * Phase 5c: thrown by update/delete when the target row is an is_system=true
 * section (header / summary / line_item). Seeded per-org at migration time
 * and protected from rename / delete. Route layer translates to HTTP 403.
 */
export class SystemSectionReadOnlyError extends Error {
  constructor(readonly sectionId: string, readonly sectionKey: string) {
    super(
      `Section '${sectionKey}' (${sectionId}) is a system section and cannot ` +
        `be renamed or deleted.`,
    );
    this.name = "SystemSectionReadOnlyError";
  }
}

/**
 * Thrown on POST when the incoming key collides with an existing section
 * (case-insensitive). Route layer translates to HTTP 409 with the existing id.
 */
export class SectionKeyConflictError extends Error {
  constructor(readonly orgId: string, readonly key: string, readonly existing: OrgSection) {
    super(
      `Section with key '${key}' already exists for org ${orgId} (id ${existing.id}).`,
    );
    this.name = "SectionKeyConflictError";
  }
}

export class OrgSectionService {
  private readonly repo: OrgSectionRepository;
  private readonly bump: ((orgId: string) => void | Promise<void>) | null;

  constructor(
    repo: OrgSectionRepository,
    options?: { bumpConfigVersion?: ((orgId: string) => void | Promise<void>) | null },
  ) {
    this.repo = repo;
    this.bump = options?.bumpConfigVersion ?? null;
  }

  async listActive(orgId: string): Promise<OrgSection[]> {
    return this.repo.listActive(orgId);
  }

  async listAll(orgId: string): Promise<OrgSection[]> {
    return this.repo.listAll(orgId);
  }

  /** Case-insensitive key lookup. Used by OrgCanonicalFieldService to validate
   *  `section_type` against the org's registry before accepting a field insert. */
  async findByKey(orgId: string, key: string): Promise<OrgSection | null> {
    return this.repo.findByKey(orgId, key);
  }

  async create(
    orgId: string,
    data: { key: string; display_name: string; sort_order?: number },
  ): Promise<OrgSection> {
    const normalisedKey = data.key.trim();
    if (!normalisedKey) {
      throw new Error("Section key cannot be empty");
    }

    const existing = await this.repo.findByKey(orgId, normalisedKey);
    if (existing) {
      throw new SectionKeyConflictError(orgId, normalisedKey, existing);
    }

    const result = await this.repo.create({
      org_id: orgId,
      key: normalisedKey,
      display_name: data.display_name.trim() || normalisedKey,
      sort_order: data.sort_order ?? 100,
      is_system: false,
      is_active: true,
    });
    await this.bumpVersion(orgId);
    return result;
  }

  /** Rename / reorder / activate-deactivate — blocked on system rows except
   *  for `is_active` flips (reserved for a future archive UI; still allowed
   *  because it's non-destructive). */
  async update(
    orgId: string,
    sectionId: string,
    data: Record<string, unknown>,
  ): Promise<OrgSection> {
    const current = await this.repo.getById(orgId, sectionId);
    if (!current) {
      throw new Error(`Section ${sectionId} not found for org ${orgId}`);
    }
    if (current.is_system) {
      // Only is_active flips are allowed on system rows.
      const keys = Object.keys(data).filter((k) => k !== "is_active");
      if (keys.length > 0) {
        throw new SystemSectionReadOnlyError(current.id, current.key);
      }
    }
    const result = await this.repo.update(orgId, sectionId, data);
    await this.bumpVersion(orgId);
    return result;
  }

  async delete(orgId: string, sectionId: string): Promise<void> {
    const current = await this.repo.getById(orgId, sectionId);
    if (!current) return;
    if (current.is_system) {
      throw new SystemSectionReadOnlyError(current.id, current.key);
    }
    await this.repo.delete(orgId, sectionId);
    await this.bumpVersion(orgId);
  }

  private async bumpVersion(orgId: string): Promise<void> {
    if (this.bump) await this.bump(orgId);
  }
}
