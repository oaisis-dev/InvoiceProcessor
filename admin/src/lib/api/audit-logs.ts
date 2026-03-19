import "server-only";

import { fetchFromBackendApi } from "@/lib/backend-api";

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
  const searchParams = new URLSearchParams();
  if (params.orgId) searchParams.set("org_id", params.orgId);
  if (params.action) searchParams.set("action", params.action);
  if (params.dateFrom) searchParams.set("date_from", params.dateFrom);
  if (params.dateTo) searchParams.set("date_to", params.dateTo);
  if (params.page) searchParams.set("page", String(params.page));
  if (params.perPage) searchParams.set("per_page", String(params.perPage));

  return fetchFromBackendApi<{ data: AuditLogListItem[]; total: number }>(
    "/api/admin/audit-logs",
    { searchParams }
  );
}
