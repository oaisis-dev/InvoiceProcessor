import type { SupabaseClientManager } from "../../db.js";
import type { ProcessingJob } from "../../models.js";

const TABLE = "processing_jobs";

export class ProcessingJobRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async acquireLock(
    invoiceId: string,
    attempt: number = 1,
  ): Promise<string | null> {
    const { data, error } = await this.db.client.rpc(
      "acquire_processing_lock",
      { p_invoice_id: invoiceId, p_attempt: attempt },
    );
    if (error) throw error;
    return (data as string) ?? null;
  }

  async updateStage(jobId: string, stage: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({ stage })
      .eq("id", jobId);
    if (error) throw error;
  }

  async complete(jobId: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),
      })
      .eq("id", jobId);
    if (error) throw error;
  }

  async fail(jobId: string, errorMessage: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({
        status: "failed",
        error_message: errorMessage,
        completed_at: new Date().toISOString(),
      })
      .eq("id", jobId);
    if (error) throw error;
  }

  async releaseStaleLocks(
    invoiceId: string,
    staleMinutes: number = 15,
  ): Promise<number> {
    const cutoff = new Date(
      Date.now() - staleMinutes * 60 * 1000,
    ).toISOString();
    const { data, error } = await this.db.client
      .from(TABLE)
      .update({
        status: "failed",
        error_message: `Stale lock released (running > ${staleMinutes}min)`,
        completed_at: new Date().toISOString(),
      })
      .eq("invoice_id", invoiceId)
      .eq("status", "running")
      .lt("started_at", cutoff);
    if (error) throw error;
    return data ? (data as unknown[]).length : 0;
  }

  static toModel(row: Record<string, unknown>): ProcessingJob {
    return {
      id: row.id as string,
      invoice_id: row.invoice_id as string,
      attempt: row.attempt as number,
      status: row.status as string,
      stage: (row.stage as string) ?? null,
      started_at: (row.started_at as string) ?? null,
      completed_at: (row.completed_at as string) ?? null,
      error_message: (row.error_message as string) ?? null,
    };
  }
}
