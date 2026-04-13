import type { SupabaseClientManager } from "../../db.js";

const TABLE = "email_accounts";
const MAX_CONSECUTIVE_FAILURES = 5;

export class EmailAccountRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async getActiveAccounts(): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("is_active", true)
      .eq("last_verification_status", "verified")
      .is("disconnected_at", null)
      .lt("consecutive_failures", MAX_CONSECUTIVE_FAILURES);
    if (error) throw error;
    return (data ?? []) as Record<string, unknown>[];
  }

  async updateTokens(
    accountId: string,
    accessTokenEncrypted: string,
    refreshTokenEncrypted: string,
    tokenExpiresAt: string,
  ): Promise<void> {
    const timestamp = new Date().toISOString();
    const payload: Record<string, unknown> = {
      access_token_encrypted: accessTokenEncrypted,
      refresh_token_encrypted: refreshTokenEncrypted,
      token_expires_at: tokenExpiresAt,
      updated_at: timestamp,
    };
    const { error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", accountId);
    if (error) throw error;
  }

  async updateLastPolled(accountId: string): Promise<void> {
    const timestamp = new Date().toISOString();
    const payload: Record<string, unknown> = {
      last_polled_at: timestamp,
      last_error: null,
      consecutive_failures: 0,
      updated_at: timestamp,
    };
    const { error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", accountId);
    if (error) throw error;
  }

  async recordPollWarning(
    accountId: string,
    warning: string,
  ): Promise<void> {
    const timestamp = new Date().toISOString();
    const payload: Record<string, unknown> = {
      last_polled_at: timestamp,
      last_error: warning.slice(0, 500),
      consecutive_failures: 0,
      updated_at: timestamp,
    };
    const { error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", accountId);
    if (error) throw error;
  }

  async recordFailure(accountId: string, errorMsg: string): Promise<void> {
    const { data: row, error: fetchError } = await this.db.client
      .from(TABLE)
      .select("consecutive_failures")
      .eq("id", accountId)
      .single();
    if (fetchError) throw fetchError;
    const current = Number((row as Record<string, unknown>)?.consecutive_failures ?? 0);
    const newCount = current + 1;
    const timestamp = new Date().toISOString();
    const payload: Record<string, unknown> = {
      consecutive_failures: newCount,
      last_error: errorMsg.slice(0, 500),
      updated_at: timestamp,
    };
    if (newCount >= MAX_CONSECUTIVE_FAILURES) {
      payload.is_active = false;
    }
    const { error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", accountId);
    if (error) throw error;
  }
}
