import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { Organization, User, Location, Invoice, EmailAccount } from "@/types/database";

export type OrganizationListItem = Organization & {
  member_count: number;
  invoice_count: number;
};

export async function getOrganizations(params: {
  search?: string;
  page?: number;
  perPage?: number;
}): Promise<{ data: OrganizationListItem[]; total: number }> {
  const supabase = createAdminClient();
  const page = params.page ?? 1;
  const perPage = params.perPage ?? 20;
  const from = (page - 1) * perPage;
  const to = from + perPage - 1;

  let query = supabase
    .from("organizations")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, to);

  if (params.search) {
    query = query.or(
      `name.ilike.%${params.search}%,slug.ilike.%${params.search}%`
    );
  }

  const { data: orgs, count, error } = await query;
  if (error) throw new Error(`Failed to load organizations: ${error.message}`);

  // Fetch counts for each org
  const orgIds = (orgs ?? []).map((o) => o.id);
  const [membersResult, invoicesResult] = await Promise.all([
    supabase
      .from("users")
      .select("org_id")
      .in("org_id", orgIds)
      .eq("is_active", true),
    supabase.from("invoices").select("org_id").in("org_id", orgIds),
  ]);

  const memberCounts = new Map<string, number>();
  const invoiceCounts = new Map<string, number>();

  for (const u of membersResult.data ?? []) {
    memberCounts.set(u.org_id, (memberCounts.get(u.org_id) ?? 0) + 1);
  }
  for (const i of invoicesResult.data ?? []) {
    invoiceCounts.set(i.org_id, (invoiceCounts.get(i.org_id) ?? 0) + 1);
  }

  const data: OrganizationListItem[] = (orgs ?? []).map((org) => ({
    ...org,
    member_count: memberCounts.get(org.id) ?? 0,
    invoice_count: invoiceCounts.get(org.id) ?? 0,
  }));

  return { data, total: count ?? 0 };
}

export async function getOrganizationById(id: string) {
  const supabase = createAdminClient();

  const [orgResult, membersResult, locationsResult, invoicesResult, emailAccountsResult] =
    await Promise.all([
      supabase.from("organizations").select("*").eq("id", id).single(),
      supabase
        .from("users")
        .select("id, email, display_name, role, is_active, created_at")
        .eq("org_id", id)
        .order("created_at", { ascending: true }),
      supabase
        .from("locations")
        .select("id, name, address, is_active, is_default, created_at")
        .eq("org_id", id)
        .order("created_at", { ascending: true }),
      supabase
        .from("invoices")
        .select("id, status, vendor_name, total_amount, source, created_at")
        .eq("org_id", id)
        .order("created_at", { ascending: false })
        .limit(10),
      supabase
        .from("email_accounts")
        .select("id, email_address, provider, is_active, created_at")
        .eq("org_id", id)
        .order("created_at", { ascending: true }),
    ]);

  if (orgResult.error) {
    throw new Error(`Organization not found: ${orgResult.error.message}`);
  }

  return {
    organization: orgResult.data as Organization,
    members: (membersResult.data ?? []) as Pick<
      User,
      "id" | "email" | "display_name" | "role" | "is_active" | "created_at"
    >[],
    locations: (locationsResult.data ?? []) as Pick<
      Location,
      "id" | "name" | "address" | "is_active" | "is_default" | "created_at"
    >[],
    recentInvoices: (invoicesResult.data ?? []) as Pick<
      Invoice,
      "id" | "status" | "vendor_name" | "total_amount" | "source" | "created_at"
    >[],
    emailAccounts: (emailAccountsResult.data ?? []) as Pick<
      EmailAccount,
      "id" | "email_address" | "provider" | "is_active" | "created_at"
    >[],
  };
}
