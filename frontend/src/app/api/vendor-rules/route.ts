import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";

export async function GET() {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = await createServerClient();

  // RLS ensures org scoping automatically
  const { data: rules, error } = await supabase
    .from("vendor_rules")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: `Failed to fetch vendor rules: ${error.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json(rules);
}

export async function POST(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = await createServerClient();

  // ---------- Parse body -----------
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // ---------- Validate required fields -----------
  const vendorName = body.vendor_name;
  const category = body.category;

  if (!vendorName || typeof vendorName !== "string" || vendorName.trim() === "") {
    return NextResponse.json(
      { error: "vendor_name is required and must be a non-empty string" },
      { status: 400 }
    );
  }

  if (!category || typeof category !== "string" || category.trim() === "") {
    return NextResponse.json(
      { error: "category is required and must be a non-empty string" },
      { status: 400 }
    );
  }

  // ---------- Look up internal user -----------
  const { data: user, error: userError } = await supabase
    .from("users")
    .select("id, org_id")
    .eq("external_id", userId)
    .single();

  if (userError || !user) {
    return NextResponse.json(
      { error: "User not found in database" },
      { status: 403 }
    );
  }

  // ---------- Build insert payload -----------
  const insertPayload: Record<string, unknown> = {
    org_id: user.org_id,
    vendor_name: (vendorName as string).trim(),
    is_active: body.is_active !== undefined ? Boolean(body.is_active) : true,
    field_mappings: body.field_mappings ?? {},
    category_overrides: body.category_overrides ?? { default: (category as string).trim() },
    approved_emails: Array.isArray(body.approved_emails) ? body.approved_emails : [],
  };

  // ---------- Insert -----------
  const { data: rule, error: insertError } = await supabase
    .from("vendor_rules")
    .insert(insertPayload)
    .select("*")
    .single();

  if (insertError || !rule) {
    return NextResponse.json(
      { error: `Failed to create vendor rule: ${insertError?.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json(rule, { status: 201 });
}
