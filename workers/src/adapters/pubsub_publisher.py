"""MessagePublisher implementation using Google Cloud Pub/Sub.

Publishes invoice processing messages to a Pub/Sub topic.
Used by the email intake worker to trigger processing after ingestion.
"""

from __future__ import annotations

import asyncio
import json

from google.cloud import pubsub_v1  # type: ignore[attr-defined]

from src.domain.events import PubSubMessage
from src.domain.exceptions import ProviderError
from src.utils.logging import get_logger

logger = get_logger(__name__)


class PubSubPublisher:
    """Google Cloud Pub/Sub adapter implementing MessagePublisher protocol."""

    def __init__(self, project_id: str, topic_name: str) -> None:
        self._topic_path = f"projects/{project_id}/topics/{topic_name}"
        self._publisher: pubsub_v1.PublisherClient | None = None

    def _get_publisher(self) -> pubsub_v1.PublisherClient:
        if self._publisher is None:
            self._publisher = pubsub_v1.PublisherClient()
        return self._publisher

    async def publish(self, message: PubSubMessage) -> str:
        """Publish a message to the configured Pub/Sub topic."""
        try:
            return await asyncio.to_thread(self._publish_sync, message)
        except ProviderError:
            raise
        except Exception as exc:
            logger.error("Pub/Sub publish failed: %s", exc)
            raise ProviderError(f"Pub/Sub publish failed: {exc}") from exc

    def _publish_sync(self, message: PubSubMessage) -> str:
        publisher = self._get_publisher()
        data = json.dumps(
            {
                "invoice_id": message.invoice_id,
                "org_id": message.org_id,
                "attempt": message.attempt,
                "source": message.source,
            }
        ).encode("utf-8")

        future = publisher.publish(self._topic_path, data)
        message_id: str = future.result()
        logger.info(
            "Published message %s for invoice %s", message_id, message.invoice_id
        )
        return message_id
