import type { SupabaseClientManager } from "../../db.js";

export class StatsRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async getPlatformStats(): Promise<Record<string, number>> {
    const sevenDaysAgo = new Date(
      Date.now() - 7 * 24 * 60 * 60 * 1000,
    ).toISOString();

    const { count: totalOrgs, error: e1 } = await this.db.client
      .from("organizations")
      .select("id", { count: "exact", head: true });
    if (e1) throw e1;

    const { count: totalUsers, error: e2 } = await this.db.client
      .from("users")
      .select("id", { count: "exact", head: true });
    if (e2) throw e2;

    const { count: totalInvoices, error: e3 } = await this.db.client
      .from("invoices")
      .select("id", { count: "exact", head: true });
    if (e3) throw e3;

    const { count: weekInvoices, error: e4 } = await this.db.client
      .from("invoices")
      .select("id", { count: "exact", head: true })
      .gte("created_at", sevenDaysAgo);
    if (e4) throw e4;

    const { count: paidOrgs, error: e5 } = await this.db.client
      .from("organizations")
      .select("id", { count: "exact", head: true })
      .not("payment_subscription_id", "is", null);
    if (e5) throw e5;

    const { count: pendingContacts, error: e6 } = await this.db.client
      .from("contact_requests")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending");
    if (e6) throw e6;

    return {
      total_orgs: totalOrgs ?? 0,
      total_users: totalUsers ?? 0,
      total_invoices: totalInvoices ?? 0,
      invoices_this_week: weekInvoices ?? 0,
      paid_orgs: paidOrgs ?? 0,
      pending_contact_requests: pendingContacts ?? 0,
    };
  }
}
