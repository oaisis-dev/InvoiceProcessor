import type { SupabaseClientManager } from "../../db.js";

const TABLE = "email_blocklist";

function extractEmail(raw: string): string {
  const match = raw.match(/<([^>]+)>/);
  return (match?.[1] ?? raw).toLowerCase().trim();
}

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
   * Extracts the email address from "Name <email>" format first.
   */
  async isBlocked(orgId: string, senderEmail: string): Promise<boolean> {
    const email = extractEmail(senderEmail);
    const domain = email.split("@")[1];
    if (!domain) return false;

    // Use separate queries to avoid PostgREST filter escaping issues
    const { data: emailMatch, error: emailError } = await this.db.client
      .from(TABLE)
      .select("id")
      .eq("org_id", orgId)
      .eq("type", "email")
      .eq("value", email)
      .limit(1);

    if (emailError) throw emailError;
    if ((emailMatch ?? []).length > 0) return true;

    const { data: domainMatch, error: domainError } = await this.db.client
      .from(TABLE)
      .select("id")
      .eq("org_id", orgId)
      .eq("type", "domain")
      .eq("value", domain)
      .limit(1);

    if (domainError) throw domainError;
    return (domainMatch ?? []).length > 0;
  }
}
