import { cache } from "react";
import { auth } from "@clerk/nextjs/server";
import { parseOrgSettings } from "@/lib/settings/export-routing";
import type {
  Location,
  Organization,
  UserRole,
} from "@/types/database";

export type SettingsLocation = Pick<Location, "id" | "name" | "is_active">;

export type OrgSettingsBundle = {
  organization: Organization | null;
  locations: SettingsLocation[];
};

type AppUserRow = {
  id: string;
  org_id: string;
  role: UserRole | null;
  is_active: boolean | null;
};

/**
 * Fetch the Clerk-linked app user once per request. Other helpers
 * (getCurrentUserRole, getOrgSettingsBundle) piggyback on this cached result
 * so we only hit the users table once per server render.
 */
export const getCurrentAppUser = cache(
  async (): Promise<AppUserRow | null> => {
    const { userId } = await auth();
    if (!userId) return null;

    // Use admin client to bypass RLS — avoids "user_id is ambiguous" errors
    // from RLS policies that join tables with user_id columns, and also
    // avoids the slow Clerk getToken() round-trip.
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("users")
      .select("id, org_id, role, is_active")
      .or(
        `external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`,
      )
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to fetch current user: ${error.message}`);
    }
    return (data as AppUserRow | null) ?? null;
  },
);

/**
 * Fetch the current user's organization settings.
 * Wrapped in React.cache so layout + page + client prefetches share a single
 * per-request promise instead of issuing duplicate queries.
 */
export const getOrgSettingsBundle = cache(
  async (): Promise<OrgSettingsBundle> => {
    const user = await getCurrentAppUser();
    if (!user) {
      return { organization: null, locations: [] };
    }

    // Use admin client for read-only settings queries — avoids a second
    // Clerk getToken() round-trip. Auth is already verified via getCurrentAppUser().
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const supabase = createAdminClient();
    const [orgResult, locationsResult] = await Promise.all([
      supabase
        .from("organizations")
        .select("*")
        .eq("id", user.org_id)
        .single(),
      supabase
        .from("locations")
        .select("id, name, is_active")
        .eq("org_id", user.org_id)
        .eq("is_active", true)
        .order("name", { ascending: true }),
    ]);

    if (orgResult.error) {
      if (orgResult.error.code === "PGRST116") {
        return { organization: null, locations: [] };
      }
      throw new Error(
        `Failed to fetch org settings: ${orgResult.error.message}`,
      );
    }

    if (locationsResult.error) {
      throw new Error(
        `Failed to fetch organization locations: ${locationsResult.error.message}`,
      );
    }

    const orgData = orgResult.data;
    const organization = {
      ...(orgData as Organization),
      settings: parseOrgSettings(
        (orgData.settings ?? {}) as Record<string, unknown>,
      ),
    };

    return {
      organization,
      locations: (locationsResult.data ?? []) as SettingsLocation[],
    };
  },
);

export const getOrgSettings = cache(
  async (): Promise<Organization | null> => {
    const { organization } = await getOrgSettingsBundle();
    return organization;
  },
);

/**
 * Cached per request so nested server components (dashboard layout, settings
 * layout, each settings page) only pay for one DB query instead of 2-3.
 */
export const getCurrentUserRole = cache(
  async (): Promise<UserRole | null> => {
    const user = await getCurrentAppUser();
    return user?.role ?? null;
  },
);

