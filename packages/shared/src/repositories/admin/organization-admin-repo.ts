import type { SupabaseClientManager } from "../../db.js";

export class OrganizationAdminRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listPaginated(
    search?: string | null,
    page: number = 1,
    perPage: number = 20,
  ): Promise<{ data: Record<string, unknown>[]; total: number }> {
    const offsetFrom = (page - 1) * perPage;
    const offsetTo = offsetFrom + perPage - 1;

    let query = this.db.client
      .from("organizations")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(offsetFrom, offsetTo);

    if (search) {
      query = query.or(`name.ilike.%${search}%,slug.ilike.%${search}%`);
    }

    const { data: orgs, count, error } = await query;
    if (error) throw error;
    const total = count ?? 0;
    const orgList = (orgs ?? []) as Record<string, unknown>[];

    if (orgList.length === 0) {
      return { data: [], total };
    }

    const orgIds = orgList.map((o) => o.id as string);

    const { data: membersData, error: membersErr } = await this.db.client
      .from("users")
      .select("org_id")
      .in("org_id", orgIds)
      .eq("is_active", true);
    if (membersErr) throw membersErr;

    const { data: invoicesData, error: invoicesErr } = await this.db.client
      .from("invoices")
      .select("org_id")
      .in("org_id", orgIds);
    if (invoicesErr) throw invoicesErr;

    const memberCounts: Record<string, number> = {};
    for (const u of (membersData ?? []) as Record<string, unknown>[]) {
      const oid = u.org_id as string;
      memberCounts[oid] = (memberCounts[oid] ?? 0) + 1;
    }

    const invoiceCounts: Record<string, number> = {};
    for (const i of (invoicesData ?? []) as Record<string, unknown>[]) {
      const oid = i.org_id as string;
      invoiceCounts[oid] = (invoiceCounts[oid] ?? 0) + 1;
    }

    const result: Record<string, unknown>[] = [];
    for (const org of orgList) {
      org.member_count = memberCounts[org.id as string] ?? 0;
      org.invoice_count = invoiceCounts[org.id as string] ?? 0;
      result.push(org);
    }

    return { data: result, total };
  }

  async getDetail(orgId: string): Promise<Record<string, unknown>> {
    const { data: org, error: orgErr } = await this.db.client
      .from("organizations")
      .select("*")
      .eq("id", orgId)
      .maybeSingle();
    if (orgErr) throw orgErr;
    if (!org) throw new Error(`Organization not found: ${orgId}`);

    const { data: members, error: membersErr } = await this.db.client
      .from("users")
      .select("id, email, display_name, role, is_active, created_at")
      .eq("org_id", orgId)
      .order("created_at", { ascending: true });
    if (membersErr) throw membersErr;

    const { data: locations, error: locErr } = await this.db.client
      .from("locations")
      .select("id, name, address, is_active, is_default, created_at")
      .eq("org_id", orgId)
      .order("created_at", { ascending: true });
    if (locErr) throw locErr;

    const { data: invoices, error: invErr } = await this.db.client
      .from("invoices")
      .select("id, status, vendor_name, total_amount, source, created_at")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(10);
    if (invErr) throw invErr;

    const { data: emailAccounts, error: emailErr } = await this.db.client
      .from("email_accounts")
      .select("id, email_address, provider, is_active, created_at")
      .eq("org_id", orgId)
      .order("created_at", { ascending: true });
    if (emailErr) throw emailErr;

    return {
      organization: org,
      members: members ?? [],
      locations: locations ?? [],
      recentInvoices: invoices ?? [],
      emailAccounts: emailAccounts ?? [],
    };
  }
}
