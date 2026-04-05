import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/auth/switch-org
 * Body: { orgId: string }
 *
 * Switches the user's currently-active organization. Verifies the user
 * has an active membership for the target org, then updates:
 *   - users.org_id / role / location_id to match the membership
 *   - Clerk publicMetadata.org_id
 *
 * The caller must reload the page / session after this returns so that
 * server components re-read the new active org.
 */
export async function POST(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Unauthorized" } },
      { status: 401 }
    );
  }

  let body: { orgId?: unknown } = {};
  try {
    body = (await request.json()) as { orgId?: unknown };
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_BODY", message: "Invalid JSON body" } },
      { status: 400 }
    );
  }

  const targetOrgId = typeof body.orgId === "string" ? body.orgId.trim() : "";
  if (!targetOrgId) {
    return NextResponse.json(
      { error: { code: "INVALID_ORG_ID", message: "orgId is required" } },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();

  const { data: appUser, error: userError } = await supabase
    .from("users")
    .select("id, org_id")
    .or(
      `external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`
    )
    .maybeSingle();

  if (userError || !appUser) {
    return NextResponse.json(
      {
        error: {
          code: "USER_NOT_FOUND",
          message: userError?.message ?? "User not found",
        },
      },
      { status: 404 }
    );
  }

  // Verify the target membership exists and is active.
  const { data: membership, error: membershipError } = await supabase
    .from("user_organization_memberships")
    .select("org_id, role, location_id, is_active")
    .eq("user_id", appUser.id)
    .eq("org_id", targetOrgId)
    .eq("is_active", true)
    .maybeSingle();

  if (membershipError) {
    return NextResponse.json(
      { error: { code: "LOOKUP_FAILED", message: membershipError.message } },
      { status: 500 }
    );
  }

  if (!membership) {
    return NextResponse.json(
      {
        error: {
          code: "MEMBERSHIP_NOT_FOUND",
          message: "You are not a member of that organization.",
        },
      },
      { status: 403 }
    );
  }

  // If the membership has no location assigned, fall back to the org's
  // default location so users.location_id is never left stale.
  let resolvedLocationId: string | null = membership.location_id as string | null;
  if (!resolvedLocationId) {
    const { data: defaultLocation } = await supabase
      .from("locations")
      .select("id")
      .eq("org_id", targetOrgId)
      .eq("is_default", true)
      .maybeSingle();
    resolvedLocationId = (defaultLocation?.id as string | null) ?? null;
  }

  const { error: updateError } = await supabase
    .from("users")
    .update({
      org_id: targetOrgId,
      role: membership.role,
      location_id: resolvedLocationId,
    })
    .eq("id", appUser.id);

  if (updateError) {
    return NextResponse.json(
      { error: { code: "UPDATE_FAILED", message: updateError.message } },
      { status: 500 }
    );
  }

  const clerk = await clerkClient();
  await clerk.users.updateUserMetadata(userId, {
    publicMetadata: { org_id: targetOrgId },
  });

  return NextResponse.json({
    orgId: targetOrgId,
    role: membership.role,
  });
}
