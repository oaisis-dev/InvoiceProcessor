import { NextRequest, NextResponse } from "next/server";
import { requirePlatformAdmin, hasPermission } from "@/lib/authz";
import {
  createPlatformAdmin,
  updatePlatformAdmin,
  deletePlatformAdmin,
} from "@/lib/queries/admins";
import type { PlatformAdminPermission } from "@/types/database";

const VALID_PERMISSIONS: PlatformAdminPermission[] = [
  "read_orgs",
  "manage_billing",
  "impersonate",
  "manage_plans",
  "view_audit_logs",
  "manage_platform",
];

function validatePermissions(perms: unknown): perms is PlatformAdminPermission[] {
  return (
    Array.isArray(perms) &&
    perms.every((p) => VALID_PERMISSIONS.includes(p as PlatformAdminPermission))
  );
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requirePlatformAdmin();
    if (!hasPermission(ctx, "manage_platform")) {
      return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
    }

    const body = await request.json();
    const { clerk_user_id, email, display_name, permissions } = body;

    if (!clerk_user_id || typeof clerk_user_id !== "string" || !clerk_user_id.trim()) {
      return NextResponse.json({ error: "clerk_user_id is required" }, { status: 400 });
    }
    if (!email || typeof email !== "string" || !email.trim()) {
      return NextResponse.json({ error: "email is required" }, { status: 400 });
    }
    if (!validatePermissions(permissions)) {
      return NextResponse.json({ error: "Invalid permissions" }, { status: 400 });
    }

    const admin = await createPlatformAdmin({
      clerk_user_id: clerk_user_id.trim(),
      email: email.trim(),
      display_name: display_name?.trim() || null,
      permissions,
    });

    return NextResponse.json(admin, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (message.includes("UNAUTHORIZED") || message.includes("ACCESS_DENIED")) {
      return NextResponse.json({ error: message }, { status: 401 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const ctx = await requirePlatformAdmin();
    if (!hasPermission(ctx, "manage_platform")) {
      return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
    }

    const body = await request.json();
    const { id, display_name, permissions, is_active } = body;

    if (!id || typeof id !== "string") {
      return NextResponse.json({ error: "id is required" }, { status: 400 });
    }

    // Prevent deactivating yourself
    if (id === ctx.adminId && is_active === false) {
      return NextResponse.json(
        { error: "Cannot deactivate your own account" },
        { status: 400 }
      );
    }

    // Prevent removing manage_platform from yourself
    if (
      id === ctx.adminId &&
      permissions &&
      !permissions.includes("manage_platform")
    ) {
      return NextResponse.json(
        { error: "Cannot remove manage_platform from your own account" },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {};
    if (display_name !== undefined) updates.display_name = display_name?.trim() || null;
    if (permissions !== undefined) {
      if (!validatePermissions(permissions)) {
        return NextResponse.json({ error: "Invalid permissions" }, { status: 400 });
      }
      updates.permissions = permissions;
    }
    if (is_active !== undefined) updates.is_active = is_active;

    const admin = await updatePlatformAdmin(id, updates);
    return NextResponse.json(admin);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (message.includes("UNAUTHORIZED") || message.includes("ACCESS_DENIED")) {
      return NextResponse.json({ error: message }, { status: 401 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const ctx = await requirePlatformAdmin();
    if (!hasPermission(ctx, "manage_platform")) {
      return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "id is required" }, { status: 400 });
    }

    // Prevent deleting yourself
    if (id === ctx.adminId) {
      return NextResponse.json(
        { error: "Cannot delete your own account" },
        { status: 400 }
      );
    }

    await deletePlatformAdmin(id);
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (message.includes("UNAUTHORIZED") || message.includes("ACCESS_DENIED")) {
      return NextResponse.json({ error: message }, { status: 401 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
