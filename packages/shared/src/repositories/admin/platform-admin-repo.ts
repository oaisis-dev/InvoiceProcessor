import type { SupabaseClientManager } from "../../db.js";

const TABLE = "platform_admins";

export class PlatformAdminRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async listAll(): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .order("created_at", { ascending: true });
    if (error) throw error;
    return (data ?? []) as Record<string, unknown>[];
  }

  async getByEmail(email: string): Promise<Record<string, unknown> | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("email", email)
      .maybeSingle();
    if (error) throw error;
    return (data as Record<string, unknown>) ?? null;
  }

  async getById(adminId: string): Promise<Record<string, unknown> | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("id", adminId)
      .maybeSingle();
    if (error) throw error;
    return (data as Record<string, unknown>) ?? null;
  }

  async create(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .insert(payload)
      .select();
    if (error) throw error;
    const rows = (data ?? []) as Record<string, unknown>[];
    if (rows.length === 0) throw new Error("Failed to create platform admin");
    return rows[0]!;
  }

  async update(adminId: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", adminId)
      .select();
    if (error) throw error;
    const rows = (data ?? []) as Record<string, unknown>[];
    if (rows.length === 0) throw new Error(`Platform admin not found: ${adminId}`);
    return rows[0]!;
  }

  async delete(adminId: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .delete()
      .eq("id", adminId);
    if (error) throw error;
  }
}
