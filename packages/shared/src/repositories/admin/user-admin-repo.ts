import type { SupabaseClientManager } from "../../db.js";

export class UserAdminRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listPaginated(
    search?: string | null,
    page: number = 1,
    perPage: number = 20,
  ): Promise<{ data: Record<string, unknown>[]; total: number }> {
    const offsetFrom = (page - 1) * perPage;
    const offsetTo = offsetFrom + perPage - 1;

    let query = this.db.client
      .from("users")
      .select(
        "id, email, display_name, role, is_active, created_at, org_id, organizations(name, slug)",
        { count: "exact" },
      )
      .order("created_at", { ascending: false })
      .range(offsetFrom, offsetTo);

    if (search) {
      query = query.or(
        `email.ilike.%${search}%,display_name.ilike.%${search}%`,
      );
    }

    const { data: rows, count, error } = await query;
    if (error) throw error;
    const total = count ?? 0;

    const result: Record<string, unknown>[] = [];
    for (const row of (rows ?? []) as Record<string, unknown>[]) {
      const org = (row.organizations as Record<string, unknown>) ?? {};
      result.push({
        id: row.id,
        email: row.email,
        display_name: row.display_name ?? null,
        role: row.role,
        is_active: row.is_active,
        created_at: row.created_at,
        org_id: row.org_id,
        org_name: (org.name as string) ?? "Unknown",
        org_slug: (org.slug as string) ?? "",
      });
    }

    return { data: result, total };
  }
}
