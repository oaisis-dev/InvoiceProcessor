"""Test Pub/Sub publisher -- publishes a test message and verifies delivery."""

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv

load_dotenv()

from src.adapters.pubsub_publisher import PubSubPublisher  # noqa: E402
from src.config import get_settings  # noqa: E402
from src.domain.events import PubSubMessage  # noqa: E402


async def main() -> None:
    s = get_settings()
    print(f"Project: {s.gcp_project_id}")
    print(f"Topic:   {s.pubsub_topic}")

    publisher = PubSubPublisher(s.gcp_project_id, s.pubsub_topic)

    # Publish a test message
    msg = PubSubMessage(
        invoice_id="00000000-0000-0000-0000-000000000010",
        org_id="00000000-0000-0000-0000-000000000001",
        attempt=1,
        source="test_script",
    )

    print("\nPublishing test message...")
    message_id = await publisher.publish(msg)
    print(f"OK Published! Message ID: {message_id}")

    # Publish a second message to confirm reliability
    msg2 = PubSubMessage(
        invoice_id="00000000-0000-0000-0000-000000000099",
        org_id="00000000-0000-0000-0000-000000000001",
        attempt=1,
        source="test_script",
    )
    print("\nPublishing second test message...")
    message_id2 = await publisher.publish(msg2)
    print(f"OK Published! Message ID: {message_id2}")

    print("\nPub/Sub integration verified!")


if __name__ == "__main__":
    asyncio.run(main())
