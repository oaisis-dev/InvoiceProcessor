import type { SupabaseClientManager } from "../db.js";

const TABLE = "email_blocklist";

export class EmailBlocklistRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async getBlocklist(orgId: string): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Record<string, unknown>[];
  }

  async createEntry(
    orgId: string,
    type: "email" | "domain",
    value: string,
    createdBy?: string,
  ): Promise<string> {
    const normalizedValue = value.toLowerCase().trim();
    const { data, error } = await this.db.client
      .from(TABLE)
      .upsert(
        {
          org_id: orgId,
          type,
          value: normalizedValue,
          created_by: createdBy,
        },
        { onConflict: "org_id,type,value" },
      )
      .select("id")
      .single();
    if (error) throw error;
    return (data as Record<string, unknown>).id as string;
  }

  async deleteEntry(id: string): Promise<void> {
    const { error } = await this.db.client.from(TABLE).delete().eq("id", id);
    if (error) throw error;
  }

  /**
   * Check if a sender email is blocked by the org's blocklist.
   * Checks both exact email matches and domain matches.
   */
  async isBlocked(orgId: string, senderEmail: string): Promise<boolean> {
    const normalizedEmail = senderEmail.toLowerCase().trim();
    const domain = normalizedEmail.split("@")[1];

    const { data, error } = await this.db.client
      .from(TABLE)
      .select("id")
      .eq("org_id", orgId)
      .or(
        `and(type.eq.email,value.eq.${normalizedEmail}),and(type.eq.domain,value.eq.${domain})`,
      )
      .limit(1);

    if (error) throw error;
    return (data ?? []).length > 0;
  }
}
