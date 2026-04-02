import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Manages a shared Supabase client using service_role key.
 */
export class SupabaseClientManager {
  private readonly _client: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this._client = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  get client(): SupabaseClient {
    return this._client;
  }
}
