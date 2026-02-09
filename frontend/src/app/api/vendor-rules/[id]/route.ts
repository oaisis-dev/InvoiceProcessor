import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const supabase = await createServerClient();

  // ---------- Parse body -----------
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // ---------- Verify rule exists (RLS ensures org scoping) -----------
  const { data: existing, error: fetchError } = await supabase
    .from("vendor_rules")
    .select("id")
    .eq("id", id)
    .single();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Vendor rule not found" },
      { status: 404 }
    );
  }

  // ---------- Build update payload (whitelist allowed fields) -----------
  const allowedFields = [
    "vendor_name",
    "is_active",
    "field_mappings",
    "category_overrides",
    "approved_emails",
  ] as const;

  const updates: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (field in body) {
      updates[field] = body[field];
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: "No valid fields to update" },
      { status: 400 }
    );
  }

  // ---------- Update -----------
  const { data: updated, error: updateError } = await supabase
    .from("vendor_rules")
    .update(updates)
    .eq("id", id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: `Failed to update vendor rule: ${updateError?.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json(updated);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const supabase = await createServerClient();

  // ---------- Verify rule exists (RLS ensures org scoping) -----------
  const { data: existing, error: fetchError } = await supabase
    .from("vendor_rules")
    .select("id")
    .eq("id", id)
    .single();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Vendor rule not found" },
      { status: 404 }
    );
  }

  // ---------- Delete -----------
  const { error: deleteError } = await supabase
    .from("vendor_rules")
    .delete()
    .eq("id", id);

  if (deleteError) {
    return NextResponse.json(
      { error: `Failed to delete vendor rule: ${deleteError.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true }, { status: 200 });
}
