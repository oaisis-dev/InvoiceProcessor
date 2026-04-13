import type { SupabaseClientManager } from "../../db.js";

const ALLOWED_SENDERS_TABLE = "email_allowed_senders";
const RECOMMENDATIONS_TABLE = "email_sender_recommendations";
const DISCOVERY_EVENTS_TABLE = "email_sender_discovery_events";

function normalizeEmailAddress(value: string): string {
  return value.trim().toLowerCase();
}

export class EmailSenderRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async getEffectiveAllowedSenders(
    orgId: string,
    locationId: string,
  ): Promise<[Set<string>, string]> {
    // Check location-level first
    const { data: locationRows, error: locErr } = await this.db.client
      .from(ALLOWED_SENDERS_TABLE)
      .select("email_address")
      .eq("org_id", orgId)
      .eq("location_id", locationId);
    if (locErr) throw locErr;
    if (locationRows && locationRows.length > 0) {
      const emails = new Set<string>();
      for (const row of locationRows as Record<string, unknown>[]) {
        const addr = String(row.email_address ?? "").trim();
        if (addr) emails.add(normalizeEmailAddress(addr));
      }
      return [emails, "location"];
    }

    // Fall back to org-level
    const { data: orgRows, error: orgErr } = await this.db.client
      .from(ALLOWED_SENDERS_TABLE)
      .select("email_address")
      .eq("org_id", orgId)
      .is("location_id", null);
    if (orgErr) throw orgErr;
    if (orgRows && orgRows.length > 0) {
      const emails = new Set<string>();
      for (const row of orgRows as Record<string, unknown>[]) {
        const addr = String(row.email_address ?? "").trim();
        if (addr) emails.add(normalizeEmailAddress(addr));
      }
      return [emails, "org"];
    }

    return [new Set(), "none"];
  }

  async upsertSenderRecommendation(params: {
    orgId: string;
    locationId: string;
    emailAccountId: string | null;
    messageId: string;
    senderEmail: string;
    senderName: string | null;
    sampleSubject: string;
    sourceReason?: string;
  }): Promise<boolean> {
    const normalizedSender = normalizeEmailAddress(params.senderEmail);
    const normalizedMessageId = String(params.messageId ?? "").trim();
    if (!normalizedSender || !normalizedMessageId) return false;

    // Check if event already exists
    const { data: existingEvent, error: eventErr } = await this.db.client
      .from(DISCOVERY_EVENTS_TABLE)
      .select("id")
      .eq("org_id", params.orgId)
      .eq("location_id", params.locationId)
      .eq("message_id", normalizedMessageId)
      .maybeSingle();
    if (eventErr) throw eventErr;
    if (existingEvent) return false;

    // Check existing recommendation
    const { data: existing, error: recErr } = await this.db.client
      .from(RECOMMENDATIONS_TABLE)
      .select("id, status, seen_count, first_seen_at")
      .eq("org_id", params.orgId)
      .eq("location_id", params.locationId)
      .eq("sender_email", normalizedSender)
      .maybeSingle();
    if (recErr) throw recErr;

    const timestamp = new Date().toISOString();
    const sourceReason = params.sourceReason ?? "subject_keyword_match";

    if (existing) {
      const rec = existing as Record<string, unknown>;
      const nextSeenCount = Number(rec.seen_count ?? 0) + 1;
      const updates: Record<string, unknown> = {
        email_account_id: params.emailAccountId,
        sender_email: normalizedSender,
        sender_name: params.senderName,
        sample_subject: params.sampleSubject,
        source_reason: sourceReason,
        last_seen_at: timestamp,
        seen_count: nextSeenCount,
        updated_at: timestamp,
      };
      const { error } = await this.db.client
        .from(RECOMMENDATIONS_TABLE)
        .update(updates)
        .eq("id", rec.id as string);
      if (error) throw error;
    } else {
      const { error } = await this.db.client
        .from(RECOMMENDATIONS_TABLE)
        .insert({
          org_id: params.orgId,
          location_id: params.locationId,
          email_account_id: params.emailAccountId,
          sender_email: normalizedSender,
          sender_name: params.senderName,
          sample_subject: params.sampleSubject,
          source_reason: sourceReason,
          status: "pending",
          first_seen_at: timestamp,
          last_seen_at: timestamp,
          seen_count: 1,
        });
      if (error) throw error;
    }

    // Record discovery event
    const { error: insertErr } = await this.db.client
      .from(DISCOVERY_EVENTS_TABLE)
      .insert({
        org_id: params.orgId,
        location_id: params.locationId,
        email_account_id: params.emailAccountId,
        message_id: normalizedMessageId,
        sender_email: normalizedSender,
      });
    if (insertErr) throw insertErr;
    return true;
  }

  async markRecommendationsApproved(params: {
    orgId: string;
    senderEmail: string;
    locationId?: string | null;
  }): Promise<void> {
    const normalizedSender = normalizeEmailAddress(params.senderEmail);
    if (!normalizedSender) return;

    let query = this.db.client
      .from(RECOMMENDATIONS_TABLE)
      .update({
        status: "approved",
        updated_at: new Date().toISOString(),
      })
      .eq("org_id", params.orgId)
      .eq("sender_email", normalizedSender);

    if (params.locationId != null) {
      query = query.eq("location_id", params.locationId);
    }
    const { error } = await query;
    if (error) throw error;
  }
}
