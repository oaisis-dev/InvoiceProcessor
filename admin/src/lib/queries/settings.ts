import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { PlatformSetting } from "@/types/database";

export async function getPlatformSettings(): Promise<PlatformSetting[]> {
  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from("platform_settings")
    .select("*")
    .order("key", { ascending: true });

  if (error) {
    throw new Error(`Failed to load platform settings: ${error.message}`);
  }

  return (data ?? []) as PlatformSetting[];
}
