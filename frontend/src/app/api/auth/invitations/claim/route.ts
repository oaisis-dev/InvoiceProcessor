import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  buildDisplayName,
  getIdentityColumnFromEnv,
} from "@/lib/provisioning";
import { claimInvitation } from "@/lib/organization-members";

type ClaimPayload = {
  invitationId?: string;
};

function badRequest(message: string) {
  return NextResponse.json(
    { error: { code: "INVALID_INVITATION_CLAIM", message } },
    { status: 400 }
  );
}

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Unauthorized" } },
      { status: 401 }
    );
  }

  let body: ClaimPayload;
  try {
    body = (await request.json()) as ClaimPayload;
  } catch {
    return badRequest("Invalid JSON body.");
  }

  if (typeof body.invitationId !== "string" || !body.invitationId.trim()) {
    return badRequest("invitationId is required.");
  }

  const clerk = await clerkClient();
  const clerkUser = await clerk.users.getUser(userId);
  const primaryEmail = clerkUser.emailAddresses?.[0]?.emailAddress;

  if (!primaryEmail) {
    return NextResponse.json(
      { error: { code: "NO_EMAIL", message: "No email address on Clerk user." } },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();
  const displayName = buildDisplayName(
    primaryEmail,
    [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ")
  );

  try {
    const claimed = await claimInvitation(supabase, {
      invitationId: body.invitationId.trim(),
      clerkUserId: userId,
      email: primaryEmail,
      displayName,
      identityColumn: getIdentityColumnFromEnv(),
    });

    await clerk.users.updateUserMetadata(userId, {
      publicMetadata: { org_id: claimed.orgId },
    });

    const adminSupabase = createAdminClient();
    const { error: auditError } = await adminSupabase.from("audit_logs").insert({
      org_id: claimed.orgId,
      user_id: claimed.memberId,
      action: "member_invite_accepted",
      resource_type: "organization_invitation",
      resource_id: claimed.invitationId,
      changes: {
        role: claimed.role,
        source: "getting_started",
      },
    });

    if (auditError) {
      console.error(
        "Failed to write invite acceptance audit log:",
        auditError.message
      );
    }

    return NextResponse.json({
      provisioned: true,
      orgId: claimed.orgId,
      role: claimed.role,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to claim invitation.";
    const status = message.includes("already provisioned")
      || message.includes("already linked to another workspace")
      || message.includes("already provisioned for another workspace")
      ? 409
      : message.includes("no longer available")
        || message.includes("missing a default location")
        ? 400
        : 500;

    return NextResponse.json(
      {
        error: {
          code:
            status === 409
              ? "ACCOUNT_ALREADY_PROVISIONED"
              : status === 400
                ? "INVITATION_CLAIM_FAILED"
                : "INVITATION_CLAIM_ERROR",
          message,
        },
      },
      { status }
    );
  }
}
