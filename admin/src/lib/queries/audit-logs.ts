import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

export type AuditLogListItem = {
  id: string;
  org_id: string;
  user_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  changes: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
  user_email: string | null;
  org_name: string | null;
};

export async function getAuditLogs(params: {
  orgId?: string;
  action?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  perPage?: number;
}): Promise<{ data: AuditLogListItem[]; total: number }> {
  const supabase = createAdminClient();
  const page = params.page ?? 1;
  const perPage = params.perPage ?? 20;
  const from = (page - 1) * perPage;
  const to = from + perPage - 1;

  let query = supabase
    .from("audit_logs")
    .select("*, users(email), organizations(name)", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, to);

  if (params.orgId) {
    query = query.eq("org_id", params.orgId);
  }
  if (params.action) {
    query = query.eq("action", params.action);
  }
  if (params.dateFrom) {
    query = query.gte("created_at", params.dateFrom);
  }
  if (params.dateTo) {
    query = query.lte("created_at", params.dateTo);
  }

  const { data, count, error } = await query;
  if (error) throw new Error(`Failed to load audit logs: ${error.message}`);

  const logs: AuditLogListItem[] = (data ?? []).map((row) => {
    const user = row.users as unknown as { email: string } | null;
    const org = row.organizations as unknown as { name: string } | null;
    return {
      id: row.id,
      org_id: row.org_id,
      user_id: row.user_id,
      action: row.action,
      resource_type: row.resource_type,
      resource_id: row.resource_id,
      changes: row.changes,
      ip_address: row.ip_address,
      created_at: row.created_at,
      user_email: user?.email ?? null,
      org_name: org?.name ?? null,
    };
  });

  return { data: logs, total: count ?? 0 };
}
