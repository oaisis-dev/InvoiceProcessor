import type { SupabaseClientManager } from "../../db.js";

export class SubscriptionAdminRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listPlans(): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.db.client
      .from("subscription_plans")
      .select("*")
      .order("sort_order", { ascending: true });
    if (error) throw error;
    return (data ?? []) as Record<string, unknown>[];
  }

  async upsertPlan(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const planId = payload.id;
    delete payload.id;
    let response;
    if (planId) {
      const { data, error } = await this.db.client
        .from("subscription_plans")
        .update(payload)
        .eq("id", planId as string)
        .select();
      if (error) throw error;
      response = data;
    } else {
      const { data, error } = await this.db.client
        .from("subscription_plans")
        .insert(payload)
        .select();
      if (error) throw error;
      response = data;
    }
    const rows = (response ?? []) as Record<string, unknown>[];
    if (rows.length === 0) throw new Error("Failed to upsert subscription plan");
    return rows[0]!;
  }

  async getOrgSubscription(orgId: string): Promise<Record<string, unknown>> {
    const { data: org, error: orgErr } = await this.db.client
      .from("organizations")
      .select(
        "id, name, workspace_type, plan_id, payment_customer_id, payment_subscription_id, payment_provider, subscription_status, grace_period_end, monthly_invoice_limit, max_users",
      )
      .eq("id", orgId)
      .maybeSingle();
    if (orgErr) throw orgErr;
    if (!org) throw new Error(`Organization not found: ${orgId}`);
    const orgData = org as Record<string, unknown>;

    let plan: Record<string, unknown> | null = null;
    if (orgData.plan_id) {
      const { data: planData, error: planErr } = await this.db.client
        .from("subscription_plans")
        .select("*")
        .eq("id", orgData.plan_id as string)
        .maybeSingle();
      if (planErr) throw planErr;
      plan = (planData as Record<string, unknown>) ?? null;
    }

    const { data: usageData, error: usageErr } = await this.db.client.rpc(
      "get_subscription_usage",
      { p_org_id: orgId },
    );
    if (usageErr) throw usageErr;
    let usage: unknown = usageData;
    if (Array.isArray(usageData)) {
      usage = usageData.length > 0 ? usageData[0] : null;
    }

    return { org: orgData, plan, usage };
  }

  async updateOrgSubscription(
    orgId: string,
    updates: Record<string, unknown>,
  ): Promise<void> {
    if (updates.plan_id && !updates.monthly_invoice_limit) {
      const { data: planData, error: planErr } = await this.db.client
        .from("subscription_plans")
        .select("monthly_invoice_limit, max_users")
        .eq("id", updates.plan_id as string)
        .maybeSingle();
      if (planErr) throw planErr;
      if (planData) {
        const pd = planData as Record<string, unknown>;
        updates.monthly_invoice_limit = pd.monthly_invoice_limit;
        updates.max_users = pd.max_users;
      }
    }
    const { error } = await this.db.client
      .from("organizations")
      .update(updates)
      .eq("id", orgId);
    if (error) throw error;
  }
}
