from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest
from src.domain.enums import EmailAttachmentStatus, EmailIngestionStatus, Source
from src.email_intake import EmailIntakeWorker
from src.ports.email_client import EmailAttachment, InvoiceEmail


def _make_email(
    message_id: str = "<test@example.com>",
    from_email: str = "vendor@example.com",
    subject: str = "Invoice Upload",
    uid: str = "1",
    filenames: list[str] | None = None,
) -> InvoiceEmail:
    filenames = filenames or ["invoice.pdf"]
    attachments = [
        EmailAttachment(filename=fn, content=b"%PDF-1.4 stub")
        for fn in filenames
    ]
    return InvoiceEmail(
        message_id=message_id,
        from_email=from_email,
        subject=subject,
        uid=uid,
        attachments=attachments,
    )


@pytest.fixture
def email_client() -> MagicMock:
    client = MagicMock()
    client.connect = MagicMock()
    client.disconnect = MagicMock()
    client.mark_as_read = MagicMock(return_value=True)
    client.fetch_invoice_emails = MagicMock(return_value=[])
    return client


@pytest.fixture
def storage() -> MagicMock:
    s = MagicMock()
    s.upload = AsyncMock(return_value="invoices/id/invoice.pdf")
    return s


@pytest.fixture
def publisher() -> MagicMock:
    p = MagicMock()
    p.publish = AsyncMock(return_value="msg-1")
    return p


@pytest.fixture
def invoice_repo() -> MagicMock:
    repo = MagicMock()
    repo.find_recent_by_file_hash = MagicMock(return_value=None)
    return repo


@pytest.fixture
def email_repo() -> MagicMock:
    repo = MagicMock()
    repo.message_id_exists = MagicMock(return_value=False)
    repo.create_ingestion = MagicMock(return_value="ingestion-1")
    repo.create_attachment = MagicMock(return_value="attachment-1")
    return repo


@pytest.fixture
def worker(
    email_client: MagicMock,
    storage: MagicMock,
    publisher: MagicMock,
    invoice_repo: MagicMock,
    email_repo: MagicMock,
) -> EmailIntakeWorker:
    return EmailIntakeWorker(
        email_client=email_client,
        storage=storage,
        publisher=publisher,
        invoice_repo=invoice_repo,
        email_repo=email_repo,
        org_id="org-001",
        location_id="loc-001",
    )


class TestEmailIntakeWorker:
    @pytest.mark.asyncio
    async def test_no_emails_returns_zero(
        self, worker: EmailIntakeWorker, email_client: MagicMock
    ) -> None:
        email_client.fetch_invoice_emails.return_value = []

        count = await worker.run("Invoice Upload", 3)

        assert count == 0
        email_client.connect.assert_called_once()
        email_client.disconnect.assert_called_once()

    @pytest.mark.asyncio
    async def test_single_email_single_attachment(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
        storage: MagicMock,
        publisher: MagicMock,
        invoice_repo: MagicMock,
        email_repo: MagicMock,
    ) -> None:
        email_client.fetch_invoice_emails.return_value = [_make_email()]

        count = await worker.run("Invoice Upload", 3)

        assert count == 1
        # GCS upload called
        storage.upload.assert_called_once()
        args = storage.upload.call_args
        assert args[0][2] == "application/pdf"  # content_type
        # Invoice row created
        invoice_repo.insert.assert_called_once()
        call_kwargs = invoice_repo.insert.call_args[1]
        assert call_kwargs["source"] == Source.email.value
        assert call_kwargs["status"] == "queued"
        assert call_kwargs["location_id"] == "loc-001"
        assert call_kwargs["file_hash"] is not None
        # Pub/Sub message published
        publisher.publish.assert_called_once()
        msg = publisher.publish.call_args[0][0]
        assert msg.source == Source.email.value
        assert msg.attempt == 1
        # Email marked as read
        email_client.mark_as_read.assert_called_once_with("1")
        # Ingestion marked completed — use the actual generated UUID
        actual_ingestion_id = email_repo.create_ingestion.call_args[1]["ingestion_id"]
        assert email_repo.create_ingestion.call_args[1]["location_id"] == "loc-001"
        email_repo.update_status.assert_called_once_with(
            actual_ingestion_id,
            EmailIngestionStatus.completed,
        )

    @pytest.mark.asyncio
    async def test_multiple_attachments_queues_each(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
        storage: MagicMock,
        publisher: MagicMock,
        invoice_repo: MagicMock,
    ) -> None:
        email_client.fetch_invoice_emails.return_value = [
            _make_email(filenames=["inv1.pdf", "inv2.pdf", "inv3.pdf"])
        ]

        count = await worker.run("Invoice Upload", 3)

        assert count == 3
        assert storage.upload.call_count == 3
        assert invoice_repo.insert.call_count == 3
        assert publisher.publish.call_count == 3

    @pytest.mark.asyncio
    async def test_duplicate_email_skipped(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
        email_repo: MagicMock,
        storage: MagicMock,
    ) -> None:
        email_repo.message_id_exists.return_value = True
        email_client.fetch_invoice_emails.return_value = [_make_email()]

        count = await worker.run("Invoice Upload", 3)

        assert count == 0
        email_repo.message_id_exists.assert_called_once_with(
            "org-001", "loc-001", "<test@example.com>"
        )
        storage.upload.assert_not_called()
        email_repo.create_ingestion.assert_not_called()

    @pytest.mark.asyncio
    async def test_duplicate_attachment_hash_is_skipped(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
        invoice_repo: MagicMock,
        publisher: MagicMock,
        storage: MagicMock,
        email_repo: MagicMock,
    ) -> None:
        invoice_repo.find_recent_by_file_hash.return_value = "inv-existing"
        email_client.fetch_invoice_emails.return_value = [_make_email()]

        count = await worker.run("Invoice Upload", 3)

        assert count == 0
        storage.upload.assert_not_called()
        publisher.publish.assert_not_called()
        invoice_repo.insert.assert_not_called()
        email_repo.update_attachment_status.assert_called_once()
        update_kwargs = email_repo.update_attachment_status.call_args[1]
        assert update_kwargs["status"] == EmailAttachmentStatus.skipped

    @pytest.mark.asyncio
    async def test_upload_failure_marks_attachment_failed(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
        storage: MagicMock,
        email_repo: MagicMock,
        invoice_repo: MagicMock,
    ) -> None:
        storage.upload = AsyncMock(side_effect=RuntimeError("GCS down"))
        email_client.fetch_invoice_emails.return_value = [_make_email()]

        count = await worker.run("Invoice Upload", 3)

        assert count == 0
        invoice_repo.insert.assert_not_called()
        # Attachment marked as failed
        email_repo.update_attachment_status.assert_called_once()
        call_kwargs = email_repo.update_attachment_status.call_args[1]
        assert call_kwargs["status"] == EmailAttachmentStatus.failed
        assert "GCS down" in call_kwargs["error_message"]

    @pytest.mark.asyncio
    async def test_partial_failure_queues_successful_attachments(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
        storage: MagicMock,
        publisher: MagicMock,
        invoice_repo: MagicMock,
        email_repo: MagicMock,
    ) -> None:
        """First attachment succeeds, second fails — should queue 1."""
        storage.upload = AsyncMock(
            side_effect=[
                "invoices/id1/inv1.pdf",
                RuntimeError("GCS down"),
            ]
        )
        email_client.fetch_invoice_emails.return_value = [
            _make_email(filenames=["inv1.pdf", "inv2.pdf"])
        ]

        count = await worker.run("Invoice Upload", 3)

        assert count == 1
        assert invoice_repo.insert.call_count == 1
        assert publisher.publish.call_count == 1

    @pytest.mark.asyncio
    async def test_multiple_emails_processed(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
        storage: MagicMock,
        publisher: MagicMock,
    ) -> None:
        email_client.fetch_invoice_emails.return_value = [
            _make_email(message_id="<a@x.com>", uid="1"),
            _make_email(message_id="<b@x.com>", uid="2"),
        ]

        count = await worker.run("Invoice Upload", 3)

        assert count == 2
        assert storage.upload.call_count == 2
        assert publisher.publish.call_count == 2

    @pytest.mark.asyncio
    async def test_disconnect_called_even_on_error(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
    ) -> None:
        email_client.fetch_invoice_emails.side_effect = RuntimeError("IMAP error")

        with pytest.raises(RuntimeError):
            await worker.run("Invoice Upload", 3)

        email_client.disconnect.assert_called_once()
