"""Set up Pub/Sub emulator: create topic + push subscription.

Prerequisite: emulator running on localhost:8085
    docker run -d --name pubsub-emulator -p 8085:8085 \
      gcr.io/google.com/cloudsdktool/google-cloud-cli:emulators \
      gcloud beta emulators pubsub start --host-port=0.0.0.0:8085

This script:
  1. Creates the topic (invoice-processing-beta)
  2. Creates a push subscription that POSTs to http://localhost:8080/process
  3. Verifies both exist

Usage:
    python scripts/setup_emulator.py
"""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

# Point client library at the emulator
EMULATOR_HOST = os.environ.get("PUBSUB_EMULATOR_HOST", "localhost:8085")
os.environ["PUBSUB_EMULATOR_HOST"] = EMULATOR_HOST

from dotenv import load_dotenv  # noqa: E402

load_dotenv()

from google.api_core.exceptions import AlreadyExists  # noqa: E402
from google.cloud import pubsub_v1  # type: ignore[attr-defined]  # noqa: E402
from src.config import get_settings  # noqa: E402


def main() -> None:
    s = get_settings()
    project_id = s.gcp_project_id
    topic_name = s.pubsub_topic
    subscription_name = f"{topic_name}-push-local"
    worker_url = "http://host.docker.internal:8080/process"
    # For emulator running in Docker, host.docker.internal resolves to the host machine.
    # If emulator runs natively, use http://localhost:8080/process instead.
    # The emulator running in Docker needs to reach the worker on the host.
    # However, the push endpoint is configured by the emulator, which runs in Docker,
    # so it needs host.docker.internal. But actually the emulator pushes FROM the
    # emulator container TO the push endpoint, so we need host.docker.internal.
    # If that doesn't work, we fall back to localhost (for native emulator).

    topic_path = f"projects/{project_id}/topics/{topic_name}"
    sub_path = f"projects/{project_id}/subscriptions/{subscription_name}"

    print(f"Emulator:      {EMULATOR_HOST}")
    print(f"Project:       {project_id}")
    print(f"Topic:         {topic_path}")
    print(f"Subscription:  {sub_path}")
    print(f"Push endpoint: {worker_url}")
    print()

    # Create topic
    publisher = pubsub_v1.PublisherClient()
    try:
        publisher.create_topic(name=topic_path)
        print(f"[1/2] Created topic: {topic_name}")
    except AlreadyExists:
        print(f"[1/2] Topic already exists: {topic_name}")

    # Create push subscription
    subscriber = pubsub_v1.SubscriberClient()
    try:
        subscriber.create_subscription(
            request={
                "name": sub_path,
                "topic": topic_path,
                "push_config": {"push_endpoint": worker_url},
                "ack_deadline_seconds": 60,
            }
        )
        print(f"[2/2] Created push subscription: {subscription_name}")
    except AlreadyExists:
        print(f"[2/2] Push subscription already exists: {subscription_name}")

    # Verify
    print("\n--- Verification ---")
    topics = list(publisher.list_topics(request={"project": f"projects/{project_id}"}))
    print(f"Topics: {[t.name.split('/')[-1] for t in topics]}")

    subs = list(subscriber.list_subscriptions(request={"project": f"projects/{project_id}"}))
    for sub in subs:
        endpoint = sub.push_config.push_endpoint if sub.push_config else "PULL"
        print(f"Subscription: {sub.name.split('/')[-1]}  ->  {endpoint}")

    print("\nEmulator ready! Now start the worker:")
    print("  cd InvoiceProcessor/workers")
    print('  set PUBSUB_EMULATOR_HOST=localhost:8085')
    print("  uvicorn src.main:app --port 8080 --reload")


if __name__ == "__main__":
    main()
