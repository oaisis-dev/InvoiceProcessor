"""Test email intake flow -- bypasses IMAP, feeds a real PDF through the full flow.

Exercises: EmailIngestionRepo -> GCS upload -> InvoiceRepo.insert -> Pub/Sub publish.
Verifies records in Supabase (email_ingestions, email_attachments, invoices).
"""

import asyncio
import sys
from pathlib import Path
from unittest.mock import MagicMock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv

load_dotenv()

from src.adapters.gcs_storage import GcsFileStorage  # noqa: E402
from src.adapters.pubsub_publisher import PubSubPublisher  # noqa: E402
from src.config import get_settings  # noqa: E402
from src.email_intake import EmailIntakeWorker  # noqa: E402
from src.ports.email_client import EmailAttachment, InvoiceEmail  # noqa: E402
from src.repositories.base import SupabaseClientManager  # noqa: E402
from src.repositories.email_ingestion_repo import EmailIngestionRepository  # noqa: E402
from src.repositories.invoice_repo import InvoiceRepository  # noqa: E402


async def main() -> None:
    s = get_settings()
    ORG_ID = "00000000-0000-0000-0000-000000000001"

    print("=== Email Intake Integration Test ===\n")
    print(f"Project:  {s.gcp_project_id}")
    print(f"Bucket:   {s.gcs_bucket_name}")
    print(f"Topic:    {s.pubsub_topic}")
    print(f"Org ID:   {ORG_ID}")

    # Pick a small sample PDF
    sample_pdf = Path("sample_invoices/invoice_fintech.pdf")
    if not sample_pdf.exists():
        pdfs = list(Path("sample_invoices").glob("*.pdf"))
        if not pdfs:
            print("ERROR: No sample invoices found")
            return
        sample_pdf = min(pdfs, key=lambda p: p.stat().st_size)

    pdf_bytes = sample_pdf.read_bytes()
    print(f"Sample:   {sample_pdf.name} ({len(pdf_bytes) / 1024:.1f} KB)")

    # Build real dependencies
    db = SupabaseClientManager(s.supabase_url, s.supabase_service_role_key)
    storage = GcsFileStorage(s.gcs_bucket_name, s.gcp_project_id)
    publisher = PubSubPublisher(s.gcp_project_id, s.pubsub_topic)
    invoice_repo = InvoiceRepository(db)
    email_repo = EmailIngestionRepository(db)

    # Mock the IMAP client -- we bypass it entirely
    mock_email_client = MagicMock()
    mock_email_client.connect = MagicMock()
    mock_email_client.disconnect = MagicMock()
    mock_email_client.mark_as_read = MagicMock(return_value=True)

    # Build a fake InvoiceEmail with a real PDF attachment
    fake_email = InvoiceEmail(
        message_id="<test-email-intake-001@test.local>",
        from_email="vendor@example.com",
        subject="Invoice Upload - Test",
        uid="999",
        attachments=[
            EmailAttachment(
                filename=sample_pdf.name,
                content=pdf_bytes,
            )
        ],
    )

    # Wire fetch_invoice_emails to return our fake email
    mock_email_client.fetch_invoice_emails = MagicMock(return_value=[fake_email])

    worker = EmailIntakeWorker(
        email_client=mock_email_client,
        storage=storage,
        publisher=publisher,
        invoice_repo=invoice_repo,
        email_repo=email_repo,
        org_id=ORG_ID,
    )

    # Run the intake
    print("\n[1/4] Running email intake worker...")
    count = await worker.run(
        subject_filter="Invoice Upload",
        lookback_days=3,
    )
    print(f"OK Queued {count} invoice(s)")

    # Verify Supabase records
    print("\n[2/4] Verifying email_ingestions table...")
    ingestion_result = (
        db.client.table("email_ingestions")
        .select("*")
        .eq("message_id", "<test-email-intake-001@test.local>")
        .single()
        .execute()
    )
    ingestion = ingestion_result.data
    print(f"  ID:              {ingestion['id']}")
    print(f"  Status:          {ingestion['status']}")
    print(f"  From:            {ingestion['from_email']}")
    print(f"  Subject:         {ingestion['subject']}")
    print(f"  Attachments:     {ingestion['attachment_count']}")

    print("\n[3/4] Verifying email_attachments table...")
    attachments_result = (
        db.client.table("email_attachments")
        .select("*")
        .eq("email_ingestion_id", ingestion["id"])
        .execute()
    )
    attachments = attachments_result.data
    for att in attachments:
        print(f"  Attachment ID:   {att['id']}")
        print(f"  Filename:        {att['filename']}")
        print(f"  Status:          {att['status']}")
        print(f"  Invoice ID:      {att['invoice_id']}")
        print(f"  Stored Path:     {att['stored_path']}")

        # Verify the invoice was created
        print("\n[4/4] Verifying invoices table...")
        inv_result = (
            db.client.table("invoices")
            .select("id, status, source, original_filename, stored_path")
            .eq("id", att["invoice_id"])
            .single()
            .execute()
        )
        inv = inv_result.data
        print(f"  Invoice ID:      {inv['id']}")
        print(f"  Status:          {inv['status']}")
        print(f"  Source:          {inv['source']}")
        print(f"  Filename:        {inv['original_filename']}")
        print(f"  Stored Path:     {inv['stored_path']}")

    # Run again to verify dedup
    print("\n--- Dedup Check ---")
    print("Running intake again with same message_id...")
    mock_email_client.fetch_invoice_emails = MagicMock(return_value=[fake_email])
    count2 = await worker.run(subject_filter="Invoice Upload", lookback_days=3)
    print(f"Queued {count2} invoice(s) (expected 0 for dedup)")

    if count2 == 0:
        print("OK Dedup working correctly!")
    else:
        print("WARNING: Dedup did not prevent re-processing!")

    print("\n" + "=" * 60)
    print("EMAIL INTAKE TEST COMPLETE!")
    print("=" * 60)


if __name__ == "__main__":
    asyncio.run(main())
