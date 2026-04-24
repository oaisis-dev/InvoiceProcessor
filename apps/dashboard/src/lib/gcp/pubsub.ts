import "server-only";

import { PubSub, type Topic } from "@google-cloud/pubsub";

let _topic: Topic | null = null;

function getTopic(): Topic {
  if (!_topic) {
    const projectId = process.env.GCP_PROJECT_ID;
    const topicName = process.env.PUBSUB_TOPIC;
    if (!projectId) throw new Error("GCP_PROJECT_ID env var is required");
    if (!topicName) throw new Error("PUBSUB_TOPIC env var is required");
    _topic = new PubSub({ projectId }).topic(topicName);
  }
  return _topic;
}

interface InvoiceProcessingMessage {
  invoice_id: string;
  org_id: string;
  attempt: number;
  source: string;
}

/**
 * Publish an invoice processing message to Pub/Sub.
 * Message format matches workers/src/domain/events.py:PubSubMessage.
 *
 * Local-dev bridge: when LOCAL_WORKER_INVOICE_URL is set, ALSO POST a
 * Pub/Sub push-envelope directly to the local worker-invoice. Lets a
 * developer running `bun run dev` exercise the full pipeline without
 * deploying — otherwise messages go to staging Pub/Sub → staging's
 * push subscription → staging Cloud Run service (not the local one).
 * The real Pub/Sub publish still happens so staging/prod paths are
 * unaffected.
 */
export async function publishInvoiceProcessing(
  message: InvoiceProcessingMessage,
): Promise<string> {
  const data = Buffer.from(JSON.stringify(message));
  const messageId = await getTopic().publishMessage({ data });

  const localUrl = process.env.LOCAL_WORKER_INVOICE_URL;
  if (localUrl) {
    // Fire-and-forget — a local dev-mode convenience, not a reliability
    // path. Errors logged, not thrown, so the user-facing upload flow
    // stays successful even if the bridge call fails.
    const envelope = {
      message: {
        data: data.toString("base64"),
        messageId,
        publishTime: new Date().toISOString(),
      },
      subscription: "local-dev-bridge",
    };
    fetch(`${localUrl.replace(/\/$/, "")}/process`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(envelope),
    }).catch((err) => {
      console.warn(
        "[pubsub] local worker-invoice bridge failed (ignored):",
        err instanceof Error ? err.message : err,
      );
    });
  }

  return messageId;
}
