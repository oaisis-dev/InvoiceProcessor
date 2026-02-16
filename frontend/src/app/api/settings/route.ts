import { auth } from "@clerk/nextjs/server";
import {
  parseOrgSettings,
  validateExportRouting,
} from "@/lib/settings/export-routing";
import { createServerClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";

async function getOrgContext(userId: string) {
  const supabase = await createServerClient();

  const { data: user, error: userError } = await supabase
    .from("users")
    .select("org_id")
    .eq("external_id", userId)
    .single();

  if (userError || !user) {
    return {
      error: NextResponse.json(
        { error: { message: "User not found in database" } },
        { status: 403 }
      ),
      supabase,
      user: null,
      organization: null,
      locations: [],
    };
  }

  const { data: organization, error: orgError } = await supabase
    .from("organizations")
    .select("id, name, slug, logo_url, settings, created_at, updated_at")
    .eq("id", user.org_id)
    .single();

  if (orgError || !organization) {
    return {
      error: NextResponse.json(
        { error: { message: "Organization not found" } },
        { status: 404 }
      ),
      supabase,
      user,
      organization: null,
      locations: [],
    };
  }

  const { data: locations, error: locationsError } = await supabase
    .from("locations")
    .select("id, name, is_active")
    .eq("org_id", user.org_id)
    .order("name", { ascending: true });

  if (locationsError) {
    return {
      error: NextResponse.json(
        {
          error: {
            message: `Failed to fetch organization locations: ${locationsError.message}`,
          },
        },
        { status: 500 }
      ),
      supabase,
      user,
      organization: null,
      locations: [],
    };
  }

  return {
    error: null,
    supabase,
    user,
    organization,
    locations: (locations ?? []) as Array<{
      id: string;
      name: string;
      is_active: boolean;
    }>,
  };
}

function normalizeOrganizationSettings(
  organization: Record<string, unknown>
): Record<string, unknown> {
  return {
    ...organization,
    settings: parseOrgSettings(
      (organization.settings ?? {}) as Record<string, unknown>
    ),
  };
}

export async function GET() {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json(
      { error: { message: "Unauthorized" } },
      { status: 401 }
    );
  }

  const context = await getOrgContext(userId);
  if (context.error) {
    return context.error;
  }

  return NextResponse.json({
    organization: normalizeOrganizationSettings(context.organization),
    locations: context.locations,
  });
}

export async function PUT(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json(
      { error: { message: "Unauthorized" } },
      { status: 401 }
    );
  }

  // ---------- Parse body -----------
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { message: "Invalid JSON body" } },
      { status: 400 }
    );
  }

  const context = await getOrgContext(userId);
  if (context.error) {
    return context.error;
  }

  const updates: Record<string, unknown> = {};
  const name = body.name;
  const incomingSettings = body.settings;

  if (name !== undefined) {
    if (typeof name !== "string" || !name.trim()) {
      return NextResponse.json(
        {
          error: {
            message: "Organization name must be a non-empty string",
          },
        },
        { status: 400 }
      );
    }
    updates.name = name.trim();
  }

  if (incomingSettings !== undefined) {
    if (
      typeof incomingSettings !== "object" ||
      incomingSettings === null ||
      Array.isArray(incomingSettings)
    ) {
      return NextResponse.json(
        {
          error: {
            message: "settings must be an object",
          },
        },
        { status: 400 }
      );
    }

    const existingSettings = (context.organization.settings ?? {}) as Record<
      string,
      unknown
    >;
    const mergedSettings = {
      ...existingSettings,
      ...(incomingSettings as Record<string, unknown>),
    };
    const parsedSettings = parseOrgSettings(mergedSettings);

    const validation = validateExportRouting(
      parsedSettings.export_routing,
      context.locations.map((location) => location.id)
    );
    if (!validation.valid) {
      return NextResponse.json(
        {
          error: {
            message: "Invalid export routing configuration",
            details: validation.errors,
          },
        },
        { status: 400 }
      );
    }

    updates.settings = {
      ...mergedSettings,
      ...parsedSettings,
    };
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: { message: "No valid fields to update. Allowed: name, settings" } },
      { status: 400 }
    );
  }

  // ---------- Update organization -----------
  const { data: updated, error: updateError } = await context.supabase
    .from("organizations")
    .update(updates)
    .eq("id", context.user.org_id)
    .select("id, name, slug, logo_url, settings, created_at, updated_at")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      {
        error: {
          message: `Failed to update settings: ${updateError?.message}`,
        },
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    organization: normalizeOrganizationSettings(
      updated as unknown as Record<string, unknown>
    ),
    locations: context.locations,
  });
}
