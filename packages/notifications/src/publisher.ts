/**
 * Pub/Sub publisher for notification dispatch.
 *
 * Publishes activity event IDs to the notification-dispatch topic
 * so the dispatcher service can fan out notifications.
 */

import { PubSub } from "@google-cloud/pubsub";

/** Port for publishing notification dispatch messages. */
export interface NotificationPublisherPort {
  publish(activityEventId: string): Promise<string | null>;
}

export class PubSubNotificationPublisher implements NotificationPublisherPort {
  private readonly projectId: string;
  private readonly topicName: string;
  private pubsub: PubSub | null = null;

  constructor(projectId: string, topicName = "notification-dispatch") {
    this.projectId = projectId;
    this.topicName = topicName;
  }

  private getPubSub(): PubSub {
    this.pubsub ??= new PubSub({ projectId: this.projectId });
    return this.pubsub;
  }

  async publish(activityEventId: string): Promise<string | null> {
    try {
      const data = JSON.stringify({ activity_event_id: activityEventId });
      const buffer = Buffer.from(data, "utf-8");
      const messageId = await this.getPubSub()
        .topic(this.topicName)
        .publishMessage({ data: buffer });

      // Local-dev bridge: when LOCAL_DISPATCHER_URL is set, ALSO POST a
      // Pub/Sub push envelope directly to the local dispatcher. Mirrors the
      // worker bridge in apps/dashboard/src/lib/gcp/pubsub.ts — staging/prod
      // paths unaffected because the real publish above still happens.
      const localUrl = process.env.LOCAL_DISPATCHER_URL;
      if (localUrl) {
        const envelope = {
          message: {
            data: buffer.toString("base64"),
            messageId,
            publishTime: new Date().toISOString(),
          },
          subscription: "local-dev-bridge",
        };
        fetch(`${localUrl.replace(/\/$/, "")}/dispatch`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(envelope),
        }).catch((err) => {
          console.warn(
            "[notifications] local dispatcher bridge failed (ignored):",
            err instanceof Error ? err.message : err,
          );
        });
      }

      return messageId;
    } catch (err) {
      console.error(
        `Failed to publish notification dispatch for ${activityEventId}:`,
        err,
      );
      return null;
    }
  }
}

/**
 * HTTP notification publisher — enqueues via the queue-runner (Postgres queue),
 * replacing direct Pub/Sub. POSTs { activity_event_id } to /enqueue/notification.
 */
export class HttpNotificationPublisher implements NotificationPublisherPort {
  private readonly enqueueUrl: string;

  constructor(queueRunnerUrl: string) {
    this.enqueueUrl = `${queueRunnerUrl.replace(/\/$/, "")}/enqueue/notification`;
  }

  async publish(activityEventId: string): Promise<string | null> {
    try {
      const res = await fetch(this.enqueueUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activity_event_id: activityEventId }),
      });
      if (!res.ok) {
        console.error(
          `Failed to enqueue notification dispatch for ${activityEventId}: ${res.status}`,
        );
        return null;
      }
      const json = (await res.json().catch(() => ({}))) as {
        job_id?: string | number;
      };
      return json.job_id != null ? String(json.job_id) : null;
    } catch (err) {
      console.error(
        `Failed to enqueue notification dispatch for ${activityEventId}:`,
        err,
      );
      return null;
    }
  }
}

/** No-op publisher for environments without Pub/Sub (e.g. tests, local dev). */
export class NoOpNotificationPublisher implements NotificationPublisherPort {
  async publish(_activityEventId: string): Promise<string | null> {
    return null;
  }
}
