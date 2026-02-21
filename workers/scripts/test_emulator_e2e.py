"""Test the full Pub/Sub emulator flow.

Publishes a message to the emulator topic -> emulator pushes to local worker
-> worker processes the invoice through the full pipeline.

Prerequisites:
  1. Emulator running: docker run -d --name pubsub-emulator -p 8085:8085 ...
  2. Emulator setup:   python scripts/setup_emulator.py
  3. Worker running:    uvicorn src.main:app --port 8080

Usage:
    python scripts/test_emulator_e2e.py
"""

import os
import sys
import time
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

# Point publisher at the emulator
os.environ["PUBSUB_EMULATOR_HOST"] = "localhost:8085"

from dotenv import load_dotenv  # noqa: E402

load_dotenv()

import asyncio  # noqa: E402
from datetime import UTC  # noqa: E402

from src.adapters.gcs_storage import GcsFileStorage  # noqa: E402
from src.adapters.pubsub_publisher import PubSubPublisher  # noqa: E402
from src.config import get_settings  # noqa: E402
from src.domain.events import PubSubMessage  # noqa: E402
from src.repositories.base import SupabaseClientManager  # noqa: E402


async def main() -> None:
    s = get_settings()
    ORG_ID = "00000000-0000-0000-0000-000000000001"
    invoice_id = str(uuid.uuid4())

    print("=== Pub/Sub Emulator E2E Test ===\n")
    print(f"Emulator:   {os.environ['PUBSUB_EMULATOR_HOST']}")
    print(f"Topic:      {s.pubsub_topic}")
    print(f"Invoice ID: {invoice_id}")
    print(f"Org ID:     {ORG_ID}")

    # 1. Upload a sample PDF to GCS (real)
    # Default to staples (known-good), allow override via CLI arg
    default_name = "invoice_staples.pdf"
    if len(sys.argv) > 1 and not sys.argv[1].startswith("--"):
        default_name = sys.argv[1]

    sample_pdf = Path("sample_invoices") / default_name
    if not sample_pdf.exists():
        print(f"ERROR: {sample_pdf} not found")
        return

    pdf_bytes = sample_pdf.read_bytes()
    stored_path = f"invoices/{invoice_id}/{sample_pdf.name}"

    print(f"\n[1/4] Uploading {sample_pdf.name} to GCS...")
    storage = GcsFileStorage(s.gcs_bucket_name, s.gcp_project_id)
    await storage.upload(stored_path, pdf_bytes, "application/pdf")
    print(f"  OK -> gs://{s.gcs_bucket_name}/{stored_path}")

    # 2. Create invoice row in Supabase (real)
    print("\n[2/4] Creating invoice row in Supabase...")
    db = SupabaseClientManager(s.supabase_url, s.supabase_service_role_key)
    from datetime import datetime

    db.client.table("invoices").insert(
        {
            "id": invoice_id,
            "org_id": ORG_ID,
            "original_filename": sample_pdf.name,
            "stored_path": stored_path,
            "source": "web_upload",
            "status": "queued",
            "uploaded_at": datetime.now(UTC).isoformat(),
        }
    ).execute()
    print(f"  OK -> invoice {invoice_id} status=queued")

    # 3. Publish message to emulator
    print("\n[3/4] Publishing message to emulator...")
    publisher = PubSubPublisher(s.gcp_project_id, s.pubsub_topic)
    msg = PubSubMessage(
        invoice_id=invoice_id,
        org_id=ORG_ID,
        attempt=1,
        source="web_upload",
    )
    message_id = await publisher.publish(msg)
    print(f"  OK -> Message ID: {message_id}")
    print("  Emulator will push to http://host.docker.internal:8080/process")

    # 4. Wait for processing and check result
    print("\n[4/4] Waiting for worker to process...")
    for i in range(30):
        time.sleep(2)
        result = (
            db.client.table("invoices")
            .select(
                "status, vendor_name, invoice_number, total_amount,"
                " progress, error_message, processing_stage"
            )
            .eq("id", invoice_id)
            .single()
            .execute()
        )
        inv = result.data
        status = inv["status"]
        progress = inv.get("progress", 0)
        stage = inv.get("processing_stage", "")

        print(f"  [{(i + 1) * 2}s] status={status}  progress={progress}%  stage={stage}")

        if status in ("ready_for_review", "failed"):
            break
    else:
        print("\n  TIMEOUT: Worker did not process within 60 seconds.")
        print("  Check worker logs for errors.")
        return

    # Show results
    print("\n" + "=" * 60)
    if status == "ready_for_review":
        print("SUCCESS!")
        print(f"  Vendor:         {inv.get('vendor_name', 'N/A')}")
        print(f"  Invoice #:      {inv.get('invoice_number', 'N/A')}")
        total = inv.get("total_amount")
        total_str = f"${total:,.2f}" if total else "N/A"
        print(f"  Total:          {total_str}")
        print(f"  Progress:       {inv.get('progress', 0)}%")

        items_result = (
            db.client.table("invoice_line_items")
            .select("description, category, extended_price")
            .eq("invoice_id", invoice_id)
            .order("sort_order")
            .execute()
        )
        items = items_result.data or []
        if items:
            print(f"  Line Items:     {len(items)}")
            for item in items[:5]:
                desc = (item.get("description") or "?")[:40]
                cat = item.get("category") or "N/A"
                price = item.get("extended_price")
                price_str = f"${price:,.2f}" if price else "N/A"
                print(f"    - {desc:40} {cat:20} {price_str}")
    else:
        print("FAILED!")
        print(f"  Error: {inv.get('error_message', 'unknown')}")

    print("=" * 60)


if __name__ == "__main__":
    asyncio.run(main())
