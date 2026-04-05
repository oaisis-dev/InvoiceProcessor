import { auth } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { UserRole, WorkspaceType } from "@/types/database";

/**
 * GET /api/auth/memberships
 *
 * Returns every organization the currently-authenticated user belongs to.
 * Used by the OrganizationSwitcher to populate the dropdown.
 */
export async function GET(_request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Unauthorized" } },
      { status: 401 }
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

  if (userError) {
    return NextResponse.json(
      { error: { code: "LOOKUP_FAILED", message: userError.message } },
      { status: 500 }
    );
  }

  if (!appUser) {
    return NextResponse.json({ activeOrgId: null, memberships: [] });
  }

  const { data: rows, error: membershipError } = await supabase
    .from("user_organization_memberships")
    .select(
      "org_id, role, is_active, organizations!inner(id, name, slug, workspace_type, logo_url)"
    )
    .eq("user_id", appUser.id)
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  if (membershipError) {
    return NextResponse.json(
      { error: { code: "MEMBERSHIPS_FAILED", message: membershipError.message } },
      { status: 500 }
    );
  }

  type Row = {
    org_id: string;
    role: UserRole;
    is_active: boolean;
    organizations: {
      id: string;
      name: string;
      slug: string;
      workspace_type: WorkspaceType;
      logo_url: string | null;
    };
  };

  const memberships = ((rows ?? []) as unknown as Row[]).map((row) => ({
    orgId: row.org_id,
    role: row.role,
    name: row.organizations.name,
    slug: row.organizations.slug,
    workspaceType: row.organizations.workspace_type,
    logoUrl: row.organizations.logo_url,
    isActive: row.org_id === appUser.org_id,
  }));

  return NextResponse.json({
    activeOrgId: appUser.org_id,
    memberships,
  });
}
