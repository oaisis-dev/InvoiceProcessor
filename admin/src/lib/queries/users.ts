import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

export type UserListItem = {
  id: string;
  email: string;
  display_name: string | null;
  role: string;
  is_active: boolean;
  created_at: string;
  org_id: string;
  org_name: string;
  org_slug: string;
};

export async function getUsers(params: {
  search?: string;
  page?: number;
  perPage?: number;
}): Promise<{ data: UserListItem[]; total: number }> {
  const supabase = createAdminClient();
  const page = params.page ?? 1;
  const perPage = params.perPage ?? 20;
  const from = (page - 1) * perPage;
  const to = from + perPage - 1;

  let query = supabase
    .from("users")
    .select("id, email, display_name, role, is_active, created_at, org_id, organizations(name, slug)", {
      count: "exact",
    })
    .order("created_at", { ascending: false })
    .range(from, to);

  if (params.search) {
    query = query.or(
      `email.ilike.%${params.search}%,display_name.ilike.%${params.search}%`
    );
  }

  const { data, count, error } = await query;
  if (error) throw new Error(`Failed to load users: ${error.message}`);

  const users: UserListItem[] = (data ?? []).map((row) => {
    const org = row.organizations as unknown as { name: string; slug: string } | null;
    return {
      id: row.id,
      email: row.email,
      display_name: row.display_name,
      role: row.role,
      is_active: row.is_active,
      created_at: row.created_at,
      org_id: row.org_id,
      org_name: org?.name ?? "Unknown",
      org_slug: org?.slug ?? "",
    };
  });

  return { data: users, total: count ?? 0 };
}
