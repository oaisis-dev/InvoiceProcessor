"""Email intake worker — Cloud Run Job entry point.

Runs on a cron schedule (every 5 minutes). Polls IMAP for invoice emails,
extracts PDF attachments, uploads them to GCS, creates invoice rows in
Supabase, and publishes Pub/Sub messages to trigger processing.

Duplicate prevention:
- Rolling date window (SINCE <N days ago>) limits the IMAP search
- DB message_id dedup prevents re-processing the same email

Usage:
    python -m src.email_intake
"""

from __future__ import annotations

import asyncio
import uuid

from src.adapters.gcs_storage import GcsFileStorage
from src.adapters.imap_email import ImapEmailClient
from src.adapters.pubsub_publisher import PubSubPublisher
from src.config import get_settings
from src.domain.enums import EmailAttachmentStatus, EmailIngestionStatus, InvoiceStatus, Source
from src.domain.events import PubSubMessage
from src.ports.email_client import InvoiceEmail
from src.repositories.base import SupabaseClientManager
from src.repositories.email_ingestion_repo import EmailIngestionRepository
from src.repositories.invoice_repo import InvoiceRepository
from src.utils.logging import get_logger, setup_logging

logger = get_logger(__name__)


class EmailIntakeWorker:
    """Orchestrates the email-to-invoice ingestion flow."""

    def __init__(
        self,
        email_client: ImapEmailClient,
        storage: GcsFileStorage,
        publisher: PubSubPublisher,
        invoice_repo: InvoiceRepository,
        email_repo: EmailIngestionRepository,
        org_id: str,
        gcs_bucket_prefix: str = "invoices",
    ) -> None:
        self._email_client = email_client
        self._storage = storage
        self._publisher = publisher
        self._invoice_repo = invoice_repo
        self._email_repo = email_repo
        self._org_id = org_id
        self._gcs_prefix = gcs_bucket_prefix

    async def run(self, subject_filter: str, lookback_days: int) -> int:
        """Execute one polling cycle. Returns count of invoices queued."""
        logger.info(
            "Starting email intake (filter=%r, lookback=%d days)",
            subject_filter,
            lookback_days,
        )

        self._email_client.connect()
        try:
            emails = self._email_client.fetch_invoice_emails(
                subject_filter, lookback_days
            )
            total_queued = 0
            for email_msg in emails:
                queued = await self._process_email(email_msg)
                total_queued += queued

            logger.info("Email intake complete: %d invoices queued", total_queued)
            return total_queued
        finally:
            self._email_client.disconnect()

    async def _process_email(self, email_msg: InvoiceEmail) -> int:
        """Process a single email. Returns count of invoices queued from it."""
        if self._email_repo.message_id_exists(email_msg.message_id):
            logger.info(
                "Skipping duplicate email (message_id=%s)", email_msg.message_id
            )
            return 0

        ingestion_id = str(uuid.uuid4())
        self._email_repo.create_ingestion(
            ingestion_id=ingestion_id,
            org_id=self._org_id,
            message_id=email_msg.message_id,
            from_email=email_msg.from_email,
            subject=email_msg.subject,
            attachment_count=len(email_msg.attachments),
        )

        queued_count = 0
        try:
            for attachment in email_msg.attachments:
                invoice_id = str(uuid.uuid4())
                attachment_id = str(uuid.uuid4())
                stored_path = (
                    f"{self._gcs_prefix}/{invoice_id}/{attachment.filename}"
                )

                self._email_repo.create_attachment(
                    attachment_id=attachment_id,
                    ingestion_id=ingestion_id,
                    filename=attachment.filename,
                    status=EmailAttachmentStatus.pending,
                )

                try:
                    # Upload PDF to GCS
                    await self._storage.upload(
                        stored_path, attachment.content, "application/pdf"
                    )

                    # Create invoice row
                    self._invoice_repo.insert(
                        invoice_id=invoice_id,
                        org_id=self._org_id,
                        original_filename=attachment.filename,
                        stored_path=stored_path,
                        source=Source.email.value,
                        status=InvoiceStatus.queued.value,
                    )

                    # Publish processing message
                    await self._publisher.publish(
                        PubSubMessage(
                            invoice_id=invoice_id,
                            org_id=self._org_id,
                            attempt=1,
                            source=Source.email.value,
                        )
                    )

                    # Update attachment record with success
                    self._email_repo.update_attachment_status(
                        attachment_id=attachment_id,
                        status=EmailAttachmentStatus.queued,
                        invoice_id=invoice_id,
                        stored_path=stored_path,
                    )

                    queued_count += 1
                    logger.info(
                        "Queued invoice %s from email attachment %s",
                        invoice_id,
                        attachment.filename,
                    )

                except Exception as exc:
                    logger.error(
                        "Failed to process attachment %s: %s",
                        attachment.filename,
                        exc,
                    )
                    self._email_repo.update_attachment_status(
                        attachment_id=attachment_id,
                        status=EmailAttachmentStatus.failed,
                        error_message=str(exc),
                    )

            # Mark email as read and ingestion as completed
            self._email_client.mark_as_read(email_msg.uid)
            self._email_repo.update_status(
                ingestion_id, EmailIngestionStatus.completed
            )

        except Exception as exc:
            logger.error(
                "Failed to process email %s: %s", email_msg.message_id, exc
            )
            self._email_repo.update_status(
                ingestion_id,
                EmailIngestionStatus.failed,
                error_message=str(exc),
            )

        return queued_count


def _build_worker(settings: object) -> EmailIntakeWorker:
    """Wire up all dependencies and return the configured worker."""
    from src.config import Settings

    s: Settings = settings  # type: ignore[assignment]

    db = SupabaseClientManager(s.supabase_url, s.supabase_service_role_key)

    email_client = ImapEmailClient(
        imap_server=s.imap_server,
        smtp_server=s.smtp_server,
        smtp_port=s.smtp_port,
        username=s.email_user,
        password=s.email_pass,
    )
    storage = GcsFileStorage(s.gcs_bucket_name, s.gcp_project_id)
    publisher = PubSubPublisher(s.gcp_project_id, s.pubsub_topic)
    invoice_repo = InvoiceRepository(db)
    email_repo = EmailIngestionRepository(db)

    return EmailIntakeWorker(
        email_client=email_client,
        storage=storage,
        publisher=publisher,
        invoice_repo=invoice_repo,
        email_repo=email_repo,
        org_id=s.email_intake_org_id,
    )


async def main() -> None:
    settings = get_settings()
    setup_logging(settings.log_level)
    logger.info("Email intake worker starting")

    worker = _build_worker(settings)
    count = await worker.run(
        subject_filter=settings.email_subject_filter,
        lookback_days=settings.email_lookback_days,
    )
    logger.info("Email intake finished: %d invoices queued", count)


if __name__ == "__main__":
    asyncio.run(main())
