/**
 * Google Cloud Pub/Sub publisher.
 *
 * Publishes a message for each newly-discovered invoice attachment
 * so downstream processors can pick it up.
 */

import { PubSub } from "@google-cloud/pubsub";
import { config } from "../core/config.js";

let pubsub: PubSub | null = null;

function getPubSub(): PubSub {
  if (!pubsub) {
    pubsub = new PubSub({ projectId: config.gcpProjectId });
  }
  return pubsub;
}

export interface InvoiceMessage {
  /** Team that owns the inbox account */
  teamId: string;
  /** GCS URI of the uploaded PDF */
  gcsUri: string;
  /** Original filename */
  filename: string;
  /** Sender email address */
  senderEmail?: string;
  /** Sender domain (root) */
  senderDomain?: string;
  /** Email subject line */
  subject?: string;
}

/**
 * Publish an invoice-discovered message to Pub/Sub.
 *
 * @returns The published message ID.
 */
export async function publishInvoiceMessage(
  msg: InvoiceMessage,
): Promise<string> {
  const topic = getPubSub().topic(config.pubsubTopic);
  const data = Buffer.from(JSON.stringify(msg));
  const messageId = await topic.publishMessage({ data });
  return messageId;
}
