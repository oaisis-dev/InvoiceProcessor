import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { writeAuditLog } from "@/lib/audit-log";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  buildDisplayName,
  configureProvisionedWorkspace,
  getIdentityColumnFromEnv,
  linkExistingUserIdentity,
  normalizeWorkspaceName,
  provisionNewAccount,
} from "@/lib/provisioning";
import { listPendingInvitationsForEmail } from "@/lib/organization-members";
import type { WorkspaceType } from "@/types/database";

type OnboardingPayload = {
  workspaceType?: WorkspaceType;
  workspaceName?: string;
};

async function writeOnboardingAuditLog(
  payload: Parameters<typeof writeAuditLog>[0]
) {
  try {
    await writeAuditLog(payload);
  } catch (error) {
    console.error("Failed to write onboarding audit log:", error);
  }
}

function badRequest(message: string) {
  return NextResponse.json(
    { error: { code: "INVALID_ONBOARDING_PAYLOAD", message } },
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

  let body: OnboardingPayload;
  try {
    body = (await request.json()) as OnboardingPayload;
  } catch {
    return badRequest("Invalid JSON body.");
  }

  const workspaceType = body.workspaceType;
  const workspaceName = typeof body.workspaceName === "string"
    ? normalizeWorkspaceName(body.workspaceName)
    : "";

  if (workspaceType !== "individual" && workspaceType !== "organization") {
    return badRequest("workspaceType must be 'individual' or 'organization'.");
  }

  if (workspaceName.length < 2) {
    return badRequest("Workspace name must be at least 2 characters long.");
  }

  if (workspaceName.length > 80) {
    return badRequest("Workspace name must be 80 characters or fewer.");
  }

  const supabase = createAdminClient();

  const { data: existingUser, error: lookupError } = await supabase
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

  const clerk = await clerkClient();

  if (existingUser?.is_active) {
    try {
      await configureProvisionedWorkspace(supabase, {
        orgId: existingUser.org_id,
        workspaceName,
        workspaceType,
      });
    } catch (error) {
      return NextResponse.json(
        {
          error: {
            code: "WORKSPACE_CONFIG_FAILED",
            message:
              error instanceof Error ? error.message : "Failed to configure workspace.",
          },
        },
        { status: 500 }
      );
    }

    await clerk.users.updateUserMetadata(userId, {
      publicMetadata: { org_id: existingUser.org_id },
    });

    await writeOnboardingAuditLog({
      orgId: existingUser.org_id as string,
      userId: existingUser.id as string,
      action: "onboarding_completed",
      resourceType: "organization",
      resourceId: existingUser.org_id as string,
      changes: {
        workspace_name: workspaceName,
        workspace_type: workspaceType,
        source: "getting_started",
        completion_mode: "existing_workspace",
      },
    });

    return NextResponse.json({
      provisioned: true,
      orgId: existingUser.org_id,
      role: existingUser.role,
    });
  }
  const clerkUser = await clerk.users.getUser(userId);
  const primaryEmail = clerkUser.emailAddresses?.[0]?.emailAddress;

  if (!primaryEmail) {
    return NextResponse.json(
      { error: { code: "NO_EMAIL", message: "No email address on Clerk user" } },
      { status: 400 }
    );
  }

  const displayName = buildDisplayName(
    primaryEmail,
    [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ")
  );
  const identityColumn = getIdentityColumnFromEnv();

  const linkedUser = await linkExistingUserIdentity(supabase, {
    email: primaryEmail,
    displayName,
    clerkUserId: userId,
    identityColumn,
  });

  if (linkedUser?.error) {
    return NextResponse.json(
      { error: { code: "LINK_FAILED", message: linkedUser.error } },
      { status: 500 }
    );
  }

  if (linkedUser?.orgId && linkedUser.role) {
    await clerk.users.updateUserMetadata(userId, {
      publicMetadata: { org_id: linkedUser.orgId },
    });

    await writeOnboardingAuditLog({
      orgId: linkedUser.orgId,
      userId: linkedUser.userId,
      action: "onboarding_completed",
      resourceType: "organization",
      resourceId: linkedUser.orgId,
      changes: {
        workspace_name: null,
        workspace_type: null,
        source: "getting_started",
        completion_mode: "linked_workspace",
      },
    });

    return NextResponse.json({
      provisioned: true,
      orgId: linkedUser.orgId,
      role: linkedUser.role,
    });
  }

  const pendingInvitations = await listPendingInvitationsForEmail(
    supabase,
    primaryEmail
  );
  if (pendingInvitations.length > 0) {
    return NextResponse.json(
      {
        error: {
          code: "INVITE_PENDING_JOIN_REQUIRED",
          message:
            "You have a pending organization invitation. Join that organization before creating a new workspace.",
        },
      },
      { status: 409 }
    );
  }

  const result = await provisionNewAccount(supabase, {
    email: primaryEmail,
    displayName,
    clerkUserId: userId,
    identityColumn,
  });

  if (result.error || !result.orgId) {
    return NextResponse.json(
      {
        error: {
          code: "PROVISION_FAILED",
          message: result.error ?? "Workspace provisioning returned no organization id.",
        },
      },
      { status: 500 }
    );
  }

  try {
    await configureProvisionedWorkspace(supabase, {
      orgId: result.orgId,
      workspaceName,
      workspaceType,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          code: "WORKSPACE_CONFIG_FAILED",
          message:
            error instanceof Error ? error.message : "Failed to configure workspace.",
        },
      },
      { status: 500 }
    );
  }

  await clerk.users.updateUserMetadata(userId, {
    publicMetadata: { org_id: result.orgId },
  });

  await writeOnboardingAuditLog({
    orgId: result.orgId,
    userId: result.userId,
    action: "workspace_created",
    resourceType: "organization",
    resourceId: result.orgId,
    changes: {
      workspace_name: workspaceName,
      workspace_type: workspaceType,
      source: "getting_started",
      default_location_id: result.locationId,
    },
  });

  await writeOnboardingAuditLog({
    orgId: result.orgId,
    userId: result.userId,
    action: "onboarding_completed",
    resourceType: "organization",
    resourceId: result.orgId,
    changes: {
      workspace_name: workspaceName,
      workspace_type: workspaceType,
      source: "getting_started",
      completion_mode: "new_workspace",
    },
  });

  return NextResponse.json({
    provisioned: true,
    orgId: result.orgId,
    role: "admin",
  });
}



