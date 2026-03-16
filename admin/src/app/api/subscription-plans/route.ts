import { NextRequest, NextResponse } from "next/server";
import { requirePlatformAdmin, hasPermission } from "@/lib/authz";
import { createAdminClient } from "@/lib/supabase/admin";
import { listPlans, upsertPlan } from "@/lib/queries/subscriptions";

export async function GET() {
  try {
    await requirePlatformAdmin();
    const supabase = createAdminClient();
    const plans = await listPlans(supabase);
    return NextResponse.json({ plans });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (message.includes("UNAUTHORIZED") || message.includes("ACCESS_DENIED")) {
      return NextResponse.json({ error: message }, { status: 401 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requirePlatformAdmin();
    if (!hasPermission(ctx, "manage_plans")) {
      return NextResponse.json(
        { error: "Insufficient permissions" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const {
      id,
      workspace_type,
      tier,
      display_name,
      monthly_invoice_limit,
      max_users,
      price_cents,
      payment_price_id,
      features,
      is_active,
      sort_order,
    } = body;

    if (!id) {
      // Create: validate required fields
      if (!workspace_type || !tier || !display_name) {
        return NextResponse.json(
          { error: "workspace_type, tier, and display_name are required" },
          { status: 400 }
        );
      }
    }

    const supabase = createAdminClient();
    const plan = await upsertPlan(supabase, {
      ...(id ? { id } : {}),
      workspace_type,
      tier,
      display_name,
      monthly_invoice_limit: monthly_invoice_limit ?? 10,
      max_users: max_users ?? 1,
      price_cents: price_cents ?? 0,
      payment_price_id: payment_price_id ?? null,
      features: features ?? [],
      is_active: is_active ?? true,
      sort_order: sort_order ?? 0,
    });

    return NextResponse.json(plan, { status: id ? 200 : 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (message.includes("UNAUTHORIZED") || message.includes("ACCESS_DENIED")) {
      return NextResponse.json({ error: message }, { status: 401 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
