import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";

export async function GET() {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = await createServerClient();

  // ---------- Look up user -> org -----------
  const { data: user, error: userError } = await supabase
    .from("users")
    .select("org_id")
    .eq("external_id", userId)
    .single();

  if (userError || !user) {
    return NextResponse.json(
      { error: "User not found in database" },
      { status: 403 }
    );
  }

  // ---------- Fetch org settings (RLS scoped) -----------
  const { data: org, error: orgError } = await supabase
    .from("organizations")
    .select("id, name, slug, logo_url, settings, created_at, updated_at")
    .eq("id", user.org_id)
    .single();

  if (orgError || !org) {
    return NextResponse.json(
      { error: "Organization not found" },
      { status: 404 }
    );
  }

  return NextResponse.json(org);
}

export async function PUT(request: NextRequest) {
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

  // ---------- Look up user -> org -----------
  const { data: user, error: userError } = await supabase
    .from("users")
    .select("org_id")
    .eq("external_id", userId)
    .single();

  if (userError || !user) {
    return NextResponse.json(
      { error: "User not found in database" },
      { status: 403 }
    );
  }

  // ---------- Build update payload (whitelist allowed fields) -----------
  const allowedFields = ["name", "settings"] as const;
  const updates: Record<string, unknown> = {};

  for (const field of allowedFields) {
    if (field in body) {
      updates[field] = body[field];
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: "No valid fields to update. Allowed: name, settings" },
      { status: 400 }
    );
  }

  // ---------- Update organization -----------
  const { data: updated, error: updateError } = await supabase
    .from("organizations")
    .update(updates)
    .eq("id", user.org_id)
    .select("id, name, slug, logo_url, settings, created_at, updated_at")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: `Failed to update settings: ${updateError?.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json(updated);
}
