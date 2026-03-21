"""Pub/Sub publisher for notification dispatch.

Publishes activity event IDs to the notification-dispatch topic
so the dispatcher service can fan out notifications.
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Protocol

from google.cloud import pubsub_v1  # type: ignore[attr-defined,import-untyped]

logger = logging.getLogger(__name__)


class NotificationPublisherPort(Protocol):
    """Protocol for publishing notification dispatch messages."""

    async def publish(self, activity_event_id: str) -> str | None: ...


class PubSubNotificationPublisher:
    """Publishes activity event IDs to a Pub/Sub topic for async dispatch."""

    def __init__(self, project_id: str, topic_name: str = "notification-dispatch") -> None:
        self._topic_path = f"projects/{project_id}/topics/{topic_name}"
        self._publisher: pubsub_v1.PublisherClient | None = None

    def _get_publisher(self) -> pubsub_v1.PublisherClient:
        if self._publisher is None:
            self._publisher = pubsub_v1.PublisherClient()
        return self._publisher

    async def publish(self, activity_event_id: str) -> str | None:
        """Publish an event ID for notification dispatch. Returns the message ID."""
        try:
            return await asyncio.to_thread(self._publish_sync, activity_event_id)
        except Exception as exc:
            logger.error("Failed to publish notification dispatch for %s: %s",
                         activity_event_id, exc)
            return None

    def _publish_sync(self, activity_event_id: str) -> str:
        publisher = self._get_publisher()
        data = json.dumps({"activity_event_id": activity_event_id}).encode("utf-8")
        future = publisher.publish(self._topic_path, data)
        message_id: str = future.result()
        logger.debug("Published notification dispatch %s (msg=%s)",
                      activity_event_id, message_id)
        return message_id


class NoOpNotificationPublisher:
    """No-op publisher for environments without Pub/Sub (e.g. tests, local dev)."""

    async def publish(self, activity_event_id: str) -> str | None:
        logger.debug("NoOp notification publish: %s", activity_event_id)
        return None
