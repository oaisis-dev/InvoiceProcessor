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
      const messageId = await this.getPubSub()
        .topic(this.topicName)
        .publishMessage({ data: Buffer.from(data, "utf-8") });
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

/** No-op publisher for environments without Pub/Sub (e.g. tests, local dev). */
export class NoOpNotificationPublisher implements NotificationPublisherPort {
  async publish(_activityEventId: string): Promise<string | null> {
    return null;
  }
}
