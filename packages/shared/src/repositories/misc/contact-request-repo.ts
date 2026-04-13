import type { SupabaseClientManager } from "../../db.js";

export class ContactRequestRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async create(
    name: string,
    email: string,
    message: string | null,
    businessName: string | null,
    demoRequested: boolean,
  ): Promise<Record<string, unknown>> {
    const payload: Record<string, unknown> = {
      name,
      email,
      message,
      business_name: businessName,
      demo_requested: demoRequested,
      status: "pending",
    };
    const { data, error } = await this.db.client
      .from("contact_requests")
      .insert(payload)
      .select();
    if (error) throw error;
    return (data as Record<string, unknown>[])[0]!;
  }

  async listAll(): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.db.client
      .from("contact_requests")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Record<string, unknown>[];
  }

  async updateStatus(
    requestId: string,
    status: string,
    respondedBy?: string | null,
  ): Promise<void> {
    const payload: Record<string, unknown> = { status };
    if (respondedBy) {
      payload.responded_by = respondedBy;
    }
    const { error } = await this.db.client
      .from("contact_requests")
      .update(payload)
      .eq("id", requestId);
    if (error) throw error;
  }
}
