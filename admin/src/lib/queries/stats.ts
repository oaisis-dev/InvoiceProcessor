import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { PlatformStats } from "@/types/database";

export async function getPlatformStats(): Promise<PlatformStats> {
  const supabase = createAdminClient();

  const [orgsResult, usersResult, invoicesResult, weekInvoicesResult] =
    await Promise.all([
      supabase
        .from("organizations")
        .select("id", { count: "exact", head: true }),
      supabase.from("users").select("id", { count: "exact", head: true }),
      supabase.from("invoices").select("id", { count: "exact", head: true }),
      supabase
        .from("invoices")
        .select("id", { count: "exact", head: true })
        .gte(
          "created_at",
          new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
        ),
    ]);

  return {
    total_orgs: orgsResult.count ?? 0,
    total_users: usersResult.count ?? 0,
    total_invoices: invoicesResult.count ?? 0,
    invoices_this_week: weekInvoicesResult.count ?? 0,
  };
}
