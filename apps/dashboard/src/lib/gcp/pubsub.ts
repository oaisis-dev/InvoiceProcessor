import "server-only";

/**
 * Invoice processing enqueue — Postgres-backed queue via the queue-runner.
 *
 * Replaces the former GCP Pub/Sub publish. The queue-runner owns graphile-worker
 * and the database connection; this just POSTs the same
 * { invoice_id, org_id, attempt, source } payload to its /enqueue/invoice
 * endpoint. The signature is unchanged, so callers (upload, retry, inbox/process
 * routes) are untouched.
 */

interface InvoiceProcessingMessage {
  invoice_id: string;
  org_id: string;
  attempt: number;
  source: string;
}

function queueRunnerUrl(): string {
  const url = process.env.QUEUE_RUNNER_URL;
  if (!url) throw new Error("QUEUE_RUNNER_URL env var is required");
  return url.replace(/\/$/, "");
}

/**
 * Enqueue an invoice for processing. Returns the queue job id (as a string).
 * Throws if the queue-runner rejects the enqueue, so the calling route surfaces
 * the failure to the user (same contract as the old publish, which threw on
 * Pub/Sub errors).
 */
export async function publishInvoiceProcessing(
  message: InvoiceProcessingMessage,
): Promise<string> {
  const res = await fetch(`${queueRunnerUrl()}/enqueue/invoice`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(message),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(
      `Failed to enqueue invoice ${message.invoice_id}: ${res.status} ${body.slice(0, 300)}`,
    );
  }

  const json = (await res.json().catch(() => ({}))) as {
    job_id?: string | number;
  };
  return String(json.job_id ?? "");
}
