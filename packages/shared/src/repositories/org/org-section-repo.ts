import type { SupabaseClientManager } from "../../db.js";
import type { OrgSection } from "../../models.js";

const TABLE = "org_sections";

export class OrgSectionRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listActive(orgId: string): Promise<OrgSection[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .order("sort_order");
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async listAll(orgId: string): Promise<OrgSection[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .order("sort_order");
    if (error) throw error;
    return (data ?? []).map(toModel);
  }

  async getById(orgId: string, sectionId: string): Promise<OrgSection | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("id", sectionId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  /** Case-insensitive lookup by key — used when validating section_type on
   *  canonical-field inserts. */
  async findByKey(orgId: string, key: string): Promise<OrgSection | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .ilike("key", key)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toModel(data as Record<string, unknown>);
  }

  async create(payload: Record<string, unknown>): Promise<OrgSection> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .insert(payload)
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async update(
    orgId: string,
    sectionId: string,
    payload: Record<string, unknown>,
  ): Promise<OrgSection> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("org_id", orgId)
      .eq("id", sectionId)
      .select();
    if (error) throw error;
    return toModel((data as Record<string, unknown>[])[0]!);
  }

  async delete(orgId: string, sectionId: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .delete()
      .eq("org_id", orgId)
      .eq("id", sectionId);
    if (error) throw error;
  }
}

function toModel(row: Record<string, unknown>): OrgSection {
  return {
    id: row.id as string,
    org_id: row.org_id as string,
    key: row.key as string,
    display_name: row.display_name as string,
    sort_order: (row.sort_order as number) ?? 100,
    is_active: (row.is_active as boolean) ?? true,
    is_system: (row.is_system as boolean) ?? false,
    created_at: (row.created_at as string) ?? null,
    updated_at: (row.updated_at as string) ?? null,
  };
}
