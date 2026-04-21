import { auth } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { UserRole, WorkspaceType } from "@/types/database";

/**
 * GET /api/auth/memberships
 *
 * Returns the organization the currently-authenticated user belongs to.
 * The schema models a single org per user (users.org_id) — this endpoint
 * still returns a `memberships[]` array for forward compatibility with a
 * future many-to-many model, but in v1 it always has zero or one entry.
 *
 * Previous implementation queried a `user_organization_memberships` table
 * that was never part of the schema — returned 500 on every page load
 * ("Could not find the table 'public.user_organization_memberships' in the
 * schema cache"). Fixed by joining directly from users.org_id.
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
    .select(
      "id, org_id, role, organizations!inner(id, name, slug, workspace_type, logo_url)"
    )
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

  type UserRow = {
    id: string;
    org_id: string;
    role: UserRole;
    organizations: {
      id: string;
      name: string;
      slug: string;
      workspace_type: WorkspaceType;
      logo_url: string | null;
    };
  };
  const row = appUser as unknown as UserRow;

  const memberships = [
    {
      orgId: row.org_id,
      role: row.role,
      name: row.organizations.name,
      slug: row.organizations.slug,
      workspaceType: row.organizations.workspace_type,
      logoUrl: row.organizations.logo_url,
      isActive: true,
    },
  ];

  return NextResponse.json({
    activeOrgId: row.org_id,
    memberships,
  });
}
