import { NextRequest, NextResponse } from "next/server";
import { assertRole, forbiddenResponse, requireAuthContext } from "@/lib/auth/authz";
import { appendActivityEvent } from "@/lib/api/activity-events";
import {
  getSubscriptionUsage,
  canInviteUsers,
} from "@/lib/billing/enforcement";
import {
  createOrRefreshInvitation,
  listOrganizationMembers,
  listOrganizationPendingInvitations,
} from "@/lib/auth/organization-members";
import { sendInvitationEmail } from "@/lib/email/send-invitation";

type InvitePayload = {
  email?: string;
  role?: "admin" | "manager";
  confirmOutsideDomain?: boolean;
};

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function extractDomain(email: string) {
  return email.split("@")[1]?.toLowerCase() ?? "";
}

export async function GET() {
  const authResult = await requireAuthContext();
  if (authResult.error) {
    return authResult.error;
  }

  const { context } = authResult;
  const roleError = assertRole(context, ["admin"]);
  if (roleError) {
    return roleError;
  }

  try {
    const [members, invitations, orgResult] = await Promise.all([
      listOrganizationMembers(context.supabase, context.orgId),
      listOrganizationPendingInvitations(context.supabase, context.orgId),
      context.supabase
        .from("organizations")
        .select("domain")
        .eq("id", context.orgId)
        .maybeSingle(),
    ]);

    return NextResponse.json({
      currentUserId: context.appUserId,
      members,
      invitations,
      orgDomain: (orgResult.data?.domain as string | null) ?? null,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          code: "MEMBERS_LOAD_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Failed to load organization members.",
        },
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) {
    return authResult.error;
  }

  const { context } = authResult;
  const roleError = assertRole(context, ["admin"]);
  if (roleError) {
    return roleError;
  }

  let body: InvitePayload;
  try {
    body = (await request.json()) as InvitePayload;
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_JSON", message: "Invalid JSON body." } },
      { status: 400 }
    );
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const role = body.role === "admin" ? "admin" : body.role === "manager" ? "manager" : null;

  if (!email || !isValidEmail(email)) {
    return NextResponse.json(
      { error: { code: "INVALID_EMAIL", message: "Please provide a valid email address." } },
      { status: 400 }
    );
  }

  if (!role) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_ROLE",
          message: "Invitation role must be 'admin' or 'manager'.",
        },
      },
      { status: 400 }
    );
  }

  // Subscription enforcement: workspace type + user limit
  const usage = await getSubscriptionUsage(context.supabase, context.orgId);
  const inviteCheck = canInviteUsers(usage);
  if (!inviteCheck.allowed) {
    const code =
      usage.workspaceType === "individual"
        ? "INDIVIDUAL_WORKSPACE"
        : "USER_LIMIT_REACHED";
    return forbiddenResponse(code, inviteCheck.reason ?? "Cannot invite users");
  }

  // Domain soft-enforcement: if the org has a verified domain and the
  // invited email falls outside it, require explicit confirmation.
  const { data: orgRow } = await context.supabase
    .from("organizations")
    .select("domain")
    .eq("id", context.orgId)
    .maybeSingle();
  const orgDomain = (orgRow?.domain as string | null) ?? null;
  if (orgDomain) {
    const inviteDomain = extractDomain(email);
    if (inviteDomain && inviteDomain !== orgDomain && !body.confirmOutsideDomain) {
      return NextResponse.json(
        {
          error: {
            code: "DOMAIN_MISMATCH",
            message: `This email is outside your organization's domain (@${orgDomain}). Confirm to send anyway.`,
            orgDomain,
            inviteDomain,
          },
        },
        { status: 409 }
      );
    }
  }

  try {
    const { invitation, wasRefreshed } = await createOrRefreshInvitation(context.supabase, {
      orgId: context.orgId,
      email,
      role,
      invitedByUserId: context.appUserId,
    });

    await appendActivityEvent({
      eventType: wasRefreshed ? "member.invite_resent" : "member.invited",
      category: "member",
      severity: "info",
      resourceType: "member",
      notificationPolicy: "none",
      payload: {
        email,
        role,
      },
    });

    // Send invitation email to the invitee (fire-and-forget)
    if (invitation.invite_url) {
      // Get org name and inviter name for the email
      const { data: orgRow } = await context.supabase
        .from("organizations")
        .select("name")
        .eq("id", context.orgId)
        .single();
      const { data: userRow } = await context.supabase
        .from("users")
        .select("full_name, email")
        .eq("id", context.appUserId)
        .single();

      void sendInvitationEmail({
        recipientEmail: email,
        inviteUrl: invitation.invite_url,
        orgName: (orgRow as { name: string } | null)?.name ?? "your organization",
        invitedByName: (userRow as { full_name: string | null; email: string } | null)?.full_name
          ?? (userRow as { email: string } | null)?.email
          ?? "A team member",
        role: role === "admin" ? "Owner" : "Manager",
      }).catch((err) => {
        console.error("[members] Failed to send invitation email:", err);
      });
    }

    return NextResponse.json(
      {
        invitation,
        created: !wasRefreshed,
      },
      { status: wasRefreshed ? 200 : 201 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to create invitation.";
    const status =
      message.includes("already exists")
      || message.includes("already active in another workspace")
        ? 409
        : 500;

    return NextResponse.json(
      {
        error: {
          code: status === 409 ? "INVITATION_CONFLICT" : "INVITATION_CREATE_FAILED",
          message,
        },
      },
      { status }
    );
  }
}
