import type { SupabaseClient } from "@supabase/supabase-js";

import type { SubscriptionPlan, SubscriptionUsage } from "@/types/database";

export async function listPlans(
  supabase: SupabaseClient
): Promise<SubscriptionPlan[]> {
  const { data, error } = await supabase
    .from("subscription_plans")
    .select("*")
    .order("sort_order", { ascending: true });

  if (error) throw new Error(`Failed to fetch plans: ${error.message}`);
  return (data ?? []) as SubscriptionPlan[];
}

export async function upsertPlan(
  supabase: SupabaseClient,
  plan: Partial<SubscriptionPlan> & { id?: string }
): Promise<SubscriptionPlan> {
  if (plan.id) {
    const { data, error } = await supabase
      .from("subscription_plans")
      .update(plan)
      .eq("id", plan.id)
      .select()
      .single();

    if (error) throw new Error(`Failed to update plan: ${error.message}`);
    return data as SubscriptionPlan;
  }

  const { data, error } = await supabase
    .from("subscription_plans")
    .insert(plan)
    .select()
    .single();

  if (error) throw new Error(`Failed to create plan: ${error.message}`);
  return data as SubscriptionPlan;
}

export async function getOrgSubscription(
  supabase: SupabaseClient,
  orgId: string
): Promise<{
  org: Record<string, unknown>;
  plan: SubscriptionPlan | null;
  usage: SubscriptionUsage | null;
}> {
  const { data: org, error: orgError } = await supabase
    .from("organizations")
    .select(
      "id, name, workspace_type, plan_id, payment_customer_id, payment_subscription_id, payment_provider, subscription_status, grace_period_end, monthly_invoice_limit, max_users"
    )
    .eq("id", orgId)
    .single();

  if (orgError) throw new Error(`Failed to fetch org: ${orgError.message}`);

  let plan: SubscriptionPlan | null = null;
  if (org?.plan_id) {
    const { data } = await supabase
      .from("subscription_plans")
      .select("*")
      .eq("id", org.plan_id)
      .maybeSingle();
    plan = data as SubscriptionPlan | null;
  }

  const { data: usageData } = await supabase.rpc("get_subscription_usage", {
    p_org_id: orgId,
  });
  const usage = Array.isArray(usageData)
    ? (usageData[0] as SubscriptionUsage | undefined) ?? null
    : (usageData as SubscriptionUsage | null);

  return { org: org as Record<string, unknown>, plan, usage };
}

export async function updateOrgSubscription(
  supabase: SupabaseClient,
  orgId: string,
  updates: {
    plan_id?: string;
    monthly_invoice_limit?: number;
    max_users?: number;
    subscription_status?: string;
    grace_period_end?: string | null;
  }
): Promise<void> {
  // If plan_id is changing, copy limits from the plan
  if (updates.plan_id && !updates.monthly_invoice_limit) {
    const { data: plan } = await supabase
      .from("subscription_plans")
      .select("monthly_invoice_limit, max_users")
      .eq("id", updates.plan_id)
      .single();

    if (plan) {
      updates.monthly_invoice_limit = plan.monthly_invoice_limit;
      updates.max_users = plan.max_users;
    }
  }

  const { error } = await supabase
    .from("organizations")
    .update(updates)
    .eq("id", orgId);

  if (error) {
    throw new Error(`Failed to update org subscription: ${error.message}`);
  }
}
