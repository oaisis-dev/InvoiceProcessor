/** Processing job tools -- job locking, lifecycle, and crash recovery. */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  ProcessingJobRepository,
  type SupabaseClientManager,
} from "@invoiceprocessor/shared";
import { jsonResponse } from "./_helpers.js";

export function registerJobTools(
  server: McpServer,
  db: SupabaseClientManager,
): void {
  const repo = new ProcessingJobRepository(db);

  server.tool(
    "acquire_job_lock",
    "Acquire a processing lock for an invoice. Returns job_id or null. Uses an atomic Postgres RPC -- only one worker/agent can hold the lock.",
    {
      invoice_id: z.string(),
      attempt: z.number().default(1),
    },
    async ({ invoice_id, attempt }) => {
      const jobId = await repo.acquireLock(invoice_id, attempt);
      return jsonResponse({ job_id: jobId, invoice_id });
    },
  );

  server.tool(
    "update_job_stage",
    "Update the current processing stage of a job (breadcrumb for crash recovery).",
    {
      job_id: z.string(),
      stage: z.string(),
    },
    async ({ job_id, stage }) => {
      await repo.updateStage(job_id, stage);
      return jsonResponse({ status: "ok", job_id, stage });
    },
  );

  server.tool(
    "complete_job",
    "Mark a processing job as completed.",
    { job_id: z.string() },
    async ({ job_id }) => {
      await repo.complete(job_id);
      return jsonResponse({ status: "ok", job_id });
    },
  );

  server.tool(
    "fail_job",
    "Mark a processing job as failed with an error message.",
    {
      job_id: z.string(),
      error_message: z.string(),
    },
    async ({ job_id, error_message }) => {
      await repo.fail(job_id, error_message);
      return jsonResponse({ status: "ok", job_id });
    },
  );

  server.tool(
    "release_stale_locks",
    "Release processing locks older than stale_minutes. Returns count released. Call before acquiring a new lock to clean up after crashed workers.",
    {
      invoice_id: z.string(),
      stale_minutes: z.number().default(15),
    },
    async ({ invoice_id, stale_minutes }) => {
      const count = await repo.releaseStaleLocks(invoice_id, stale_minutes);
      return jsonResponse({ status: "ok", invoice_id, released_count: count });
    },
  );
}
