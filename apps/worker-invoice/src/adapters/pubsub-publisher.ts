/**
 * Pub/Sub notification publisher.
 *
 * Translated from backend/shared/src/notifications/publisher.py
 * Publishes activity event IDs to a notification-dispatch topic
 * so the dispatcher service can fan out notifications.
 */

import { PubSub } from "@google-cloud/pubsub";

export interface NotificationPublisher {
	publish(activityEventId: string): Promise<string | null>;
}

export class PubSubNotificationPublisher implements NotificationPublisher {
	private readonly projectId: string;
	private readonly topicName: string;
	private client: PubSub | null = null;

	constructor(projectId: string, topicName = "notification-dispatch") {
		this.projectId = projectId;
		this.topicName = topicName;
	}

	private getClient(): PubSub {
		if (!this.client) {
			this.client = new PubSub({ projectId: this.projectId });
		}
		return this.client;
	}

	async publish(activityEventId: string): Promise<string | null> {
		try {
			const client = this.getClient();
			const topic = client.topic(this.topicName);
			const data = Buffer.from(
				JSON.stringify({ activity_event_id: activityEventId }),
			);
			const messageId = await topic.publishMessage({ data });
			console.debug(
				`Published notification dispatch ${activityEventId} (msg=${messageId})`,
			);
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
 * Returns null on failure (best-effort; the dispatcher's /reconcile picks up
 * stale events later), preserving the previous publisher's contract.
 */
export class HttpNotificationPublisher implements NotificationPublisher {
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

export class NoOpNotificationPublisher implements NotificationPublisher {
	async publish(activityEventId: string): Promise<string | null> {
		console.debug(`NoOp notification publish: ${activityEventId}`);
		return null;
	}
}
