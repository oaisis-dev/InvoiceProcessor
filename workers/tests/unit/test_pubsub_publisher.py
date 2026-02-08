from __future__ import annotations

from unittest.mock import MagicMock

import pytest

from src.adapters.pubsub_publisher import PubSubPublisher
from src.domain.events import PubSubMessage


class TestPubSubPublisher:
    @pytest.mark.asyncio
    async def test_publish_sends_message(self) -> None:
        publisher = PubSubPublisher(project_id="test-project", topic_name="test-topic")
        mock_client = MagicMock()
        mock_future = MagicMock()
        mock_future.result.return_value = "msg-123"
        mock_client.publish.return_value = mock_future
        publisher._publisher = mock_client

        message = PubSubMessage(
            invoice_id="inv-001",
            org_id="org-001",
            attempt=1,
            source="web_upload",
        )
        result = await publisher.publish(message)

        assert result == "msg-123"
        mock_client.publish.assert_called_once()
        call_args = mock_client.publish.call_args
        assert call_args[0][0] == "projects/test-project/topics/test-topic"

    @pytest.mark.asyncio
    async def test_publish_encodes_message_as_json(self) -> None:
        import json

        publisher = PubSubPublisher(project_id="p", topic_name="t")
        mock_client = MagicMock()
        mock_future = MagicMock()
        mock_future.result.return_value = "msg-456"
        mock_client.publish.return_value = mock_future
        publisher._publisher = mock_client

        message = PubSubMessage(
            invoice_id="inv-002",
            org_id="org-002",
            attempt=2,
            source="email",
        )
        await publisher.publish(message)

        data_bytes = mock_client.publish.call_args[0][1]
        parsed = json.loads(data_bytes)
        assert parsed["invoice_id"] == "inv-002"
        assert parsed["org_id"] == "org-002"
        assert parsed["attempt"] == 2
        assert parsed["source"] == "email"
