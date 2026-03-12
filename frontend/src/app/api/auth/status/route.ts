import { auth, clerkClient } from "@clerk/nextjs/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { provisionNewAccount } from "@/lib/provisioning";
import { NextResponse, type NextRequest } from "next/server";

/**
 * GET /api/auth/status[?provision=true]
 *
 * Returns the current user's provisioning status. Protected by Clerk
 * middleware (requires a valid Clerk session) but uses the admin Supabase
 * client so it works before org_id is in the JWT.
 *
 * When `provision=true` is passed and the user is not yet provisioned,
 * triggers just-in-time provisioning as a fallback for delayed/failed webhooks.
 */
export async function GET(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Unauthorized" } },
      { status: 401 }
    );
  }

  const supabase = createAdminClient();

  // Look up the user by any Clerk identity column
  const { data: appUser, error: lookupError } = await supabase
    .from("users")
    .select("id, org_id, role, is_active")
    .or(
      `external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`
    )
    .maybeSingle();

  if (lookupError) {
    return NextResponse.json(
      { error: { code: "LOOKUP_FAILED", message: lookupError.message } },
      { status: 500 }
    );
  }

  if (appUser && appUser.is_active) {
    return NextResponse.json({
      provisioned: true,
      orgId: appUser.org_id,
      role: appUser.role,
    });
  }

  // Not provisioned yet — check if JIT fallback requested
  const shouldProvision =
    request.nextUrl.searchParams.get("provision") === "true";

  if (!shouldProvision) {
    return NextResponse.json({ provisioned: false });
  }

  // JIT fallback: fetch Clerk user info and provision
  const clerk = await clerkClient();
  const clerkUser = await clerk.users.getUser(userId);
  const primaryEmail = clerkUser.emailAddresses?.[0]?.emailAddress;

  if (!primaryEmail) {
    return NextResponse.json(
      { error: { code: "NO_EMAIL", message: "No email address on Clerk user" } },
      { status: 400 }
    );
  }

  // Double-check by email to avoid duplicate orgs if webhook ran concurrently
  const { data: existingByEmail } = await supabase
    .from("users")
    .select("id, org_id, role, is_active")
    .eq("email", primaryEmail)
    .maybeSingle();

  if (existingByEmail && existingByEmail.is_active) {
    return NextResponse.json({
      provisioned: true,
      orgId: existingByEmail.org_id,
      role: existingByEmail.role,
    });
  }

  const displayName =
    [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") ||
    primaryEmail.split("@")[0];

  // Determine identity column from environment
  const env = process.env.CLERK_WEBHOOK_DEFAULT_ENV === "prod" ? "prod" : "dev";
  const identityColumn =
    env === "prod" ? ("clerk_prod_id" as const) : ("clerk_dev_id" as const);

  const result = await provisionNewAccount(supabase, {
    email: primaryEmail,
    displayName,
    clerkUserId: userId,
    identityColumn,
  });

  if (result.error) {
    return NextResponse.json(
      {
        error: {
          code: "PROVISION_FAILED",
          message: result.error,
        },
      },
      { status: 500 }
    );
  }

  // Set org_id in Clerk publicMetadata so the JWT template includes it
  await clerk.users.updateUserMetadata(userId, {
    publicMetadata: { org_id: result.orgId },
  });

  return NextResponse.json({
    provisioned: true,
    orgId: result.orgId,
    role: "admin",
  });
}
