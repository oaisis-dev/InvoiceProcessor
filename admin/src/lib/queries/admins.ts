import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { PlatformAdmin, PlatformAdminPermission } from "@/types/database";

export async function getPlatformAdmins(): Promise<PlatformAdmin[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("platform_admins")
    .select("*")
    .order("created_at", { ascending: true });

  if (error) throw new Error(`Failed to load platform admins: ${error.message}`);
  return data as PlatformAdmin[];
}

export async function createPlatformAdmin(admin: {
  clerk_user_id: string;
  email: string;
  display_name: string | null;
  permissions: PlatformAdminPermission[];
}): Promise<PlatformAdmin> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("platform_admins")
    .insert(admin)
    .select()
    .single();

  if (error) throw new Error(`Failed to create platform admin: ${error.message}`);
  return data as PlatformAdmin;
}

export async function updatePlatformAdmin(
  id: string,
  updates: {
    display_name?: string | null;
    permissions?: PlatformAdminPermission[];
    is_active?: boolean;
  }
): Promise<PlatformAdmin> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("platform_admins")
    .update(updates)
    .eq("id", id)
    .select()
    .single();

  if (error) throw new Error(`Failed to update platform admin: ${error.message}`);
  return data as PlatformAdmin;
}

export async function deletePlatformAdmin(id: string): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("platform_admins")
    .delete()
    .eq("id", id);

  if (error) throw new Error(`Failed to delete platform admin: ${error.message}`);
}
