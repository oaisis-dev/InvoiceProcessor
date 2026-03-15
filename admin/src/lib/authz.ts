import "server-only";

import { auth } from "@clerk/nextjs/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PlatformAdminPermission } from "@/types/database";

export type PlatformAdminContext = {
  clerkUserId: string;
  adminId: string;
  email: string;
  displayName: string | null;
  permissions: PlatformAdminPermission[];
};

/**
 * Verify the current Clerk user is a platform admin.
 * Returns the admin context or throws an error.
 */
export async function requirePlatformAdmin(): Promise<PlatformAdminContext> {
  const { userId } = await auth();
  if (!userId) {
    throw new Error("UNAUTHORIZED");
  }

  const supabase = createAdminClient();
  const { data: admin, error } = await supabase
    .from("platform_admins")
    .select("id, email, display_name, permissions, is_active")
    .eq("clerk_user_id", userId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load platform admin: ${error.message}`);
  }
  if (!admin || !admin.is_active) {
    throw new Error("ACCESS_DENIED: Not a platform admin");
  }

  return {
    clerkUserId: userId,
    adminId: admin.id,
    email: admin.email,
    displayName: admin.display_name,
    permissions: admin.permissions as PlatformAdminPermission[],
  };
}

/**
 * Check if the admin has a specific permission.
 * `manage_platform` acts as a superadmin permission.
 */
export function hasPermission(
  ctx: PlatformAdminContext,
  perm: PlatformAdminPermission
): boolean {
  return (
    ctx.permissions.includes(perm) ||
    ctx.permissions.includes("manage_platform")
  );
}
