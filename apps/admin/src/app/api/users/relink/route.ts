import { NextResponse } from "next/server";
import { getSessionFromCookies } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

type RelinkBody = {
  email?: unknown;
  clerkUserId?: unknown;
  identityColumn?: unknown;
};

const VALID_IDENTITY_COLUMNS = new Set([
  "clerk_dev_id",
  "clerk_prod_id",
  "external_id",
]);

export async function POST(request: Request) {
  const session = await getSessionFromCookies();
  if (!session) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  if (!session.permissions.includes("manage_platform")) {
    return NextResponse.json(
      { error: "Insufficient permissions" },
      { status: 403 }
    );
  }

  let body: RelinkBody;
  try {
    body = (await request.json()) as RelinkBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim() : "";
  const clerkUserId =
    typeof body.clerkUserId === "string" ? body.clerkUserId.trim() : "";
  const identityColumn =
    typeof body.identityColumn === "string" ? body.identityColumn : "";

  if (!email) {
    return NextResponse.json({ error: "email is required" }, { status: 400 });
  }
  if (!clerkUserId) {
    return NextResponse.json(
      { error: "clerkUserId is required" },
      { status: 400 }
    );
  }
  if (!VALID_IDENTITY_COLUMNS.has(identityColumn)) {
    return NextResponse.json(
      {
        error: `identityColumn must be one of: ${Array.from(VALID_IDENTITY_COLUMNS).join(", ")}`,
      },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();

  const { data: existing, error: lookupError } = await supabase
    .from("users")
    .select("id, org_id, role")
    .ilike("email", email)
    .maybeSingle();

  if (lookupError) {
    console.error("[admin/users/relink] LOOKUP_FAILED", { email, lookupError });
    return NextResponse.json(
      { error: `Lookup failed: ${lookupError.message}` },
      { status: 500 }
    );
  }
  if (!existing) {
    return NextResponse.json(
      { error: "No user found for that email" },
      { status: 404 }
    );
  }

  const { error: updateError } = await supabase
    .from("users")
    .update({
      [identityColumn]: clerkUserId,
      is_active: true,
    })
    .eq("id", existing.id);

  if (updateError) {
    console.error("[admin/users/relink] UPDATE_FAILED", {
      email,
      identityColumn,
      updateError,
    });
    return NextResponse.json(
      { error: `Update failed: ${updateError.message}` },
      { status: 500 }
    );
  }

  // Make sure a membership row exists for the user's currently-active org so
  // org-scoped queries don't fall through.
  const { error: membershipError } = await supabase
    .from("user_organization_memberships")
    .upsert(
      {
        user_id: existing.id,
        org_id: existing.org_id,
        role: existing.role,
        is_active: true,
      },
      { onConflict: "user_id,org_id" }
    );

  if (membershipError) {
    console.error("[admin/users/relink] MEMBERSHIP_UPSERT_FAILED", {
      email,
      membershipError,
    });
    return NextResponse.json(
      { error: `Membership upsert failed: ${membershipError.message}` },
      { status: 500 }
    );
  }

  console.warn("[admin/users/relink] FORCE_RELINK", {
    actorEmail: session.email,
    targetEmail: email,
    targetUserId: existing.id,
    identityColumn,
    clerkUserId,
  });

  return NextResponse.json({
    ok: true,
    userId: existing.id,
    orgId: existing.org_id,
    identityColumn,
  });
}
