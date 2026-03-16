import { NextRequest, NextResponse } from "next/server";
import { requirePlatformAdmin, hasPermission } from "@/lib/authz";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getOrgSubscription,
  updateOrgSubscription,
} from "@/lib/queries/subscriptions";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requirePlatformAdmin();
    if (!hasPermission(ctx, "manage_billing")) {
      return NextResponse.json(
        { error: "Insufficient permissions" },
        { status: 403 }
      );
    }

    const { id } = await params;
    const supabase = createAdminClient();
    const result = await getOrgSubscription(supabase, id);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (message.includes("UNAUTHORIZED") || message.includes("ACCESS_DENIED")) {
      return NextResponse.json({ error: message }, { status: 401 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requirePlatformAdmin();
    if (!hasPermission(ctx, "manage_billing")) {
      return NextResponse.json(
        { error: "Insufficient permissions" },
        { status: 403 }
      );
    }

    const { id } = await params;
    const body = await request.json();
    const { plan_id, monthly_invoice_limit, max_users, subscription_status, grace_period_end } = body;

    const supabase = createAdminClient();
    await updateOrgSubscription(supabase, id, {
      plan_id,
      monthly_invoice_limit,
      max_users,
      subscription_status,
      grace_period_end,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (message.includes("UNAUTHORIZED") || message.includes("ACCESS_DENIED")) {
      return NextResponse.json({ error: message }, { status: 401 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
