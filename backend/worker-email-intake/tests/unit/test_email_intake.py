from __future__ import annotations

from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from shared.enums import EmailAttachmentStatus, EmailIngestionStatus, Source
from src.main import (
    EmailIntakeWorker,
    _build_gmail_client,
    _build_microsoft_client,
    _process_account,
    _user_facing_error,
)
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
    repo.get_ingestion_by_message_id = MagicMock(return_value=None)
    repo.create_ingestion = MagicMock(return_value="ingestion-1")
    repo.create_attachment = MagicMock(return_value="attachment-1")
    return repo


@pytest.fixture
def sender_repo() -> MagicMock:
    repo = MagicMock()
    repo.get_effective_allowed_senders = MagicMock(return_value=({"vendor@example.com"}, "org"))
    repo.upsert_sender_recommendation = MagicMock(return_value=True)
    return repo


@pytest.fixture
def worker(
    email_client: MagicMock,
    storage: MagicMock,
    publisher: MagicMock,
    invoice_repo: MagicMock,
    email_repo: MagicMock,
    sender_repo: MagicMock,
) -> EmailIntakeWorker:
    return EmailIntakeWorker(
        email_client=email_client,
        storage=storage,
        publisher=publisher,
        invoice_repo=invoice_repo,
        email_repo=email_repo,
        sender_repo=sender_repo,
        org_id="org-001",
        location_id="loc-001",
    )


class TestEmailIntakeWorker:
    @pytest.mark.asyncio
    async def test_no_emails_returns_zero(
        self, worker: EmailIntakeWorker, email_client: MagicMock
    ) -> None:
        email_client.fetch_invoice_emails.return_value = []

        result = await worker.run(3)

        assert result.queued_count == 0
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

        result = await worker.run(3)

        assert result.queued_count == 1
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

        result = await worker.run(3)

        assert result.queued_count == 3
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
        email_repo.get_ingestion_by_message_id.return_value = {
            "id": "ingestion-1",
            "status": EmailIngestionStatus.completed.value,
            "mark_read_status": "completed",
        }
        email_client.fetch_invoice_emails.return_value = [_make_email()]

        result = await worker.run(3)

        assert result.queued_count == 0
        email_repo.get_ingestion_by_message_id.assert_called_once_with(
            "org-001", "loc-001", "<test@example.com>"
        )
        storage.upload.assert_not_called()
        email_repo.create_ingestion.assert_not_called()

    @pytest.mark.asyncio
    async def test_duplicate_mark_read_failure_is_reported_until_recovered(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
        email_repo: MagicMock,
    ) -> None:
        email_repo.get_ingestion_by_message_id.return_value = {
            "id": "ingestion-1",
            "status": EmailIngestionStatus.completed.value,
            "mark_read_status": "failed",
        }
        email_client.fetch_invoice_emails.return_value = [_make_email()]
        email_client.mark_as_read.return_value = False

        result = await worker.run(3)

        assert result.queued_count == 0
        assert result.mark_read_failures == 1
        email_repo.record_mark_read_failure.assert_called_once()
        email_repo.record_mark_read_success.assert_not_called()
        email_repo.create_ingestion.assert_not_called()

    @pytest.mark.asyncio
    async def test_duplicate_mark_read_failure_can_recover_on_retry(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
        email_repo: MagicMock,
    ) -> None:
        email_repo.get_ingestion_by_message_id.return_value = {
            "id": "ingestion-1",
            "status": EmailIngestionStatus.completed.value,
            "mark_read_status": "failed",
        }
        email_client.fetch_invoice_emails.return_value = [_make_email()]
        email_client.mark_as_read.return_value = True

        result = await worker.run(3)

        assert result.queued_count == 0
        assert result.mark_read_failures == 0
        email_repo.record_mark_read_success.assert_called_once_with("ingestion-1")
        email_repo.record_mark_read_failure.assert_not_called()
        email_repo.create_ingestion.assert_not_called()

    @pytest.mark.asyncio
    async def test_duplicate_failed_ingestion_keeps_warning_visible(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
        email_repo: MagicMock,
    ) -> None:
        email_repo.get_ingestion_by_message_id.return_value = {
            "id": "ingestion-1",
            "status": EmailIngestionStatus.failed.value,
            "mark_read_status": "pending",
        }
        email_client.fetch_invoice_emails.return_value = [_make_email()]

        result = await worker.run(3)

        assert result.queued_count == 0
        assert result.email_failures == 1
        email_repo.record_mark_read_success.assert_not_called()
        email_repo.record_mark_read_failure.assert_not_called()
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

        result = await worker.run(3)

        assert result.queued_count == 0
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

        result = await worker.run(3)

        assert result.queued_count == 0
        assert result.attachment_failures == 1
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

        result = await worker.run(3)

        assert result.queued_count == 1
        assert result.attachment_failures == 1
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

        result = await worker.run(3)

        assert result.queued_count == 2
        assert storage.upload.call_count == 2
        assert publisher.publish.call_count == 2

    @pytest.mark.asyncio
    async def test_mark_as_read_failure_is_reported(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
    ) -> None:
        email_client.fetch_invoice_emails.return_value = [_make_email()]
        email_client.mark_as_read.return_value = False

        result = await worker.run(3)

        assert result.queued_count == 1
        assert result.mark_read_failures == 1

    @pytest.mark.asyncio
    async def test_discovery_mode_does_not_recount_the_same_unread_email(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
        sender_repo: MagicMock,
        storage: MagicMock,
    ) -> None:
        sender_repo.get_effective_allowed_senders.return_value = (set(), "none")
        sender_repo.upsert_sender_recommendation.side_effect = [True, False]
        email_client.fetch_invoice_emails.return_value = [_make_email()]

        first_result = await worker.run(3)
        second_result = await worker.run(3)

        assert first_result.recommended_sender_count == 1
        assert second_result.recommended_sender_count == 0
        storage.upload.assert_not_called()
        assert sender_repo.upsert_sender_recommendation.call_count == 2

    @pytest.mark.asyncio
    async def test_approved_sender_is_processed_even_without_discovery_keywords(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
        storage: MagicMock,
        publisher: MagicMock,
        sender_repo: MagicMock,
    ) -> None:
        sender_repo.get_effective_allowed_senders.return_value = (
            {"vendor@example.com"},
            "org",
        )
        email_client.fetch_invoice_emails.return_value = [
            _make_email(subject="Monthly statement attached")
        ]

        result = await worker.run(3)

        assert result.queued_count == 1
        storage.upload.assert_called_once()
        publisher.publish.assert_called_once()
        sender_repo.upsert_sender_recommendation.assert_not_called()

    @pytest.mark.asyncio
    async def test_disconnect_called_even_on_error(
        self,
        worker: EmailIntakeWorker,
        email_client: MagicMock,
    ) -> None:
        email_client.fetch_invoice_emails.side_effect = RuntimeError("IMAP error")

        with pytest.raises(RuntimeError):
            await worker.run(3)

        email_client.disconnect.assert_called_once()


# ---------------------------------------------------------------------------
# Multi-account orchestration tests
# ---------------------------------------------------------------------------

_FAKE_KEY_HEX = "aa" * 32  # 64 hex chars = 32 bytes


def _make_account(
    provider: str = "google",
    location_id: str = "loc-001",
    subject_filter: str = "Invoice Upload",
) -> dict:
    """Build a minimal email_accounts row dict."""
    from src.utils.token_encryption import encrypt_token

    return {
        "id": "acct-001",
        "org_id": "org-001",
        "location_id": location_id,
        "provider": provider,
        "email_address": "inbox@example.com",
        "access_token_encrypted": encrypt_token("access-tok", _FAKE_KEY_HEX),
        "refresh_token_encrypted": encrypt_token("refresh-tok", _FAKE_KEY_HEX),
        "token_expires_at": (datetime.now(UTC) + timedelta(hours=1)).isoformat(),
        "subject_filter": subject_filter,
    }


def _make_settings_mock() -> MagicMock:
    s = MagicMock()
    s.email_token_encryption_key = _FAKE_KEY_HEX
    s.google_oauth_client_id = "client-id"
    s.google_oauth_client_secret = "client-secret"
    s.microsoft_oauth_client_id = "ms-client-id"
    s.microsoft_oauth_client_secret = "ms-client-secret"
    s.microsoft_oauth_tenant_id = "common"
    s.gcs_bucket_name = "test-bucket"
    s.gcp_project_id = "test-project"
    s.pubsub_topic = "invoice-processing"
    s.email_lookback_days = 3
    s.email_intake_dedupe_window_hours = 72
    return s


class TestBuildGmailClient:
    def test_decrypts_tokens_and_returns_client(self) -> None:
        settings = _make_settings_mock()
        account_repo = MagicMock()
        account = _make_account()

        client = _build_gmail_client(settings, account_repo, account)

        assert client._access_token == "access-tok"
        assert client._refresh_token == "refresh-tok"
        assert client._client_id == "client-id"
        assert client._client_secret == "client-secret"
        assert client._token_expires_at is not None

    def test_on_token_refresh_callback_encrypts_and_persists(self) -> None:
        settings = _make_settings_mock()
        account_repo = MagicMock()
        account = _make_account()

        client = _build_gmail_client(settings, account_repo, account)

        # Simulate a token refresh callback
        new_expires = datetime.now(UTC) + timedelta(hours=2)
        assert client._on_token_refresh is not None
        client._on_token_refresh("new-access", "new-refresh", new_expires)

        account_repo.update_tokens.assert_called_once()
        call_kwargs = account_repo.update_tokens.call_args[1]
        assert call_kwargs["account_id"] == "acct-001"
        # Tokens should be encrypted (not plaintext)
        assert call_kwargs["access_token_encrypted"] != "new-access"
        assert call_kwargs["refresh_token_encrypted"] != "new-refresh"
        assert call_kwargs["token_expires_at"] == new_expires.isoformat()

    def test_handles_null_token_expires_at(self) -> None:
        settings = _make_settings_mock()
        account_repo = MagicMock()
        account = _make_account()
        account["token_expires_at"] = None

        client = _build_gmail_client(settings, account_repo, account)

        assert client._token_expires_at is None


class TestBuildMicrosoftClient:
    def test_decrypts_tokens_and_returns_client(self) -> None:
        settings = _make_settings_mock()
        account_repo = MagicMock()
        account = _make_account(provider="microsoft")

        client = _build_microsoft_client(settings, account_repo, account)

        assert client._access_token == "access-tok"
        assert client._refresh_token == "refresh-tok"
        assert client._client_id == "ms-client-id"
        assert client._client_secret == "ms-client-secret"
        assert client._tenant_id == "common"

    def test_on_token_refresh_callback_encrypts_and_persists(self) -> None:
        settings = _make_settings_mock()
        account_repo = MagicMock()
        account = _make_account(provider="microsoft")

        client = _build_microsoft_client(settings, account_repo, account)

        new_expires = datetime.now(UTC) + timedelta(hours=2)
        assert client._on_token_refresh is not None
        client._on_token_refresh("new-access", "new-refresh", new_expires)

        account_repo.update_tokens.assert_called_once()
        call_kwargs = account_repo.update_tokens.call_args[1]
        assert call_kwargs["account_id"] == "acct-001"
        assert call_kwargs["access_token_encrypted"] != "new-access"
        assert call_kwargs["refresh_token_encrypted"] != "new-refresh"
        assert call_kwargs["token_expires_at"] == new_expires.isoformat()


class TestProcessAccount:
    @pytest.mark.asyncio
    @patch("src.main.EmailSenderRepository")
    @patch("src.main.PubSubPublisher")
    @patch("src.main.GcsFileStorage")
    @patch("src.main._validate_location_scope")
    @patch("src.main._build_gmail_client")
    async def test_success_polls_and_updates_last_polled(
        self,
        mock_build: MagicMock,
        mock_validate: MagicMock,
        mock_gcs: MagicMock,
        mock_pubsub: MagicMock,
        mock_sender_repo_cls: MagicMock,
    ) -> None:
        # Mock the gmail client that _build_gmail_client returns
        mock_email_client = MagicMock()
        mock_email_client.connect = MagicMock()
        mock_email_client.disconnect = MagicMock()
        mock_email_client.fetch_invoice_emails = MagicMock(return_value=[])
        mock_build.return_value = mock_email_client

        mock_gcs.return_value = MagicMock()
        mock_pubsub.return_value = MagicMock()
        mock_sender_repo = MagicMock()
        mock_sender_repo.get_effective_allowed_senders.return_value = (
            {"vendor@example.com"},
            "org",
        )
        mock_sender_repo_cls.return_value = mock_sender_repo

        settings = _make_settings_mock()
        db = MagicMock()
        account_repo = MagicMock()
        account = _make_account()

        count = await _process_account(settings, db, account_repo, account)

        assert count == 0
        mock_build.assert_called_once_with(settings, account_repo, account)
        mock_validate.assert_called_once_with(db, "org-001", "loc-001")
        account_repo.update_last_polled.assert_called_once_with("acct-001")
        account_repo.record_failure.assert_not_called()

    @pytest.mark.asyncio
    async def test_unsupported_provider_returns_zero(self) -> None:
        settings = _make_settings_mock()
        db = MagicMock()
        account_repo = MagicMock()
        account = _make_account(provider="yahoo")

        count = await _process_account(settings, db, account_repo, account)

        assert count == 0
        account_repo.update_last_polled.assert_not_called()
        account_repo.record_failure.assert_not_called()

    @pytest.mark.asyncio
    @patch("src.main.EmailSenderRepository")
    @patch("src.main.EmailIngestionRepository")
    @patch("src.main.InvoiceRepository")
    @patch("src.main.PubSubPublisher")
    @patch("src.main.GcsFileStorage")
    @patch("src.main._validate_location_scope")
    @patch("src.main._build_gmail_client")
    @patch("src.main.EmailIntakeWorker._check_subscription_limit", return_value=True)
    async def test_partial_processing_records_poll_warning(
        self,
        _mock_sub_check: MagicMock,
        mock_build: MagicMock,
        mock_validate: MagicMock,
        mock_gcs: MagicMock,
        mock_pubsub: MagicMock,
        mock_invoice_repo_cls: MagicMock,
        mock_email_repo_cls: MagicMock,
        mock_sender_repo_cls: MagicMock,
    ) -> None:
        mock_email_client = MagicMock()
        mock_email_client.connect = MagicMock()
        mock_email_client.disconnect = MagicMock()
        mock_email_client.fetch_invoice_emails = MagicMock(return_value=[_make_email()])
        mock_email_client.mark_as_read = MagicMock(return_value=False)
        mock_build.return_value = mock_email_client

        mock_gcs.return_value = MagicMock(
            upload=AsyncMock(return_value="invoices/id/invoice.pdf")
        )
        mock_pubsub.return_value = MagicMock(publish=AsyncMock(return_value="msg-1"))

        mock_invoice_repo = MagicMock()
        mock_invoice_repo.find_recent_by_file_hash.return_value = None
        mock_invoice_repo_cls.return_value = mock_invoice_repo

        mock_email_repo = MagicMock()
        mock_email_repo.get_ingestion_by_message_id.return_value = None
        mock_email_repo_cls.return_value = mock_email_repo
        mock_sender_repo = MagicMock()
        mock_sender_repo.get_effective_allowed_senders.return_value = (
            {"vendor@example.com"},
            "org",
        )
        mock_sender_repo_cls.return_value = mock_sender_repo

        settings = _make_settings_mock()
        db = MagicMock()
        account_repo = MagicMock()
        account = _make_account()

        count = await _process_account(settings, db, account_repo, account)

        assert count == 1
        account_repo.record_poll_warning.assert_called_once()
        warning_args = account_repo.record_poll_warning.call_args[0]
        assert warning_args[0] == "acct-001"
        assert "mark-as-read failure" in warning_args[1]
        account_repo.update_last_polled.assert_not_called()
        account_repo.record_failure.assert_not_called()

    @pytest.mark.asyncio
    @patch("src.main.EmailSenderRepository")
    @patch("src.main.PubSubPublisher")
    @patch("src.main.GcsFileStorage")
    @patch("src.main._validate_location_scope")
    @patch("src.main._build_microsoft_client")
    async def test_microsoft_provider_polls_and_updates_last_polled(
        self,
        mock_build: MagicMock,
        mock_validate: MagicMock,
        mock_gcs: MagicMock,
        mock_pubsub: MagicMock,
        mock_sender_repo_cls: MagicMock,
    ) -> None:
        mock_email_client = MagicMock()
        mock_email_client.connect = MagicMock()
        mock_email_client.disconnect = MagicMock()
        mock_email_client.fetch_invoice_emails = MagicMock(return_value=[])
        mock_build.return_value = mock_email_client

        mock_gcs.return_value = MagicMock()
        mock_pubsub.return_value = MagicMock()
        mock_sender_repo = MagicMock()
        mock_sender_repo.get_effective_allowed_senders.return_value = (
            {"vendor@example.com"},
            "org",
        )
        mock_sender_repo_cls.return_value = mock_sender_repo

        settings = _make_settings_mock()
        db = MagicMock()
        account_repo = MagicMock()
        account = _make_account(provider="microsoft")

        count = await _process_account(settings, db, account_repo, account)

        assert count == 0
        mock_build.assert_called_once_with(settings, account_repo, account)
        mock_validate.assert_called_once_with(db, "org-001", "loc-001")
        account_repo.update_last_polled.assert_called_once_with("acct-001")

    @pytest.mark.asyncio
    @patch("src.main.EmailSenderRepository")
    @patch("src.main.EmailIngestionRepository")
    @patch("src.main.InvoiceRepository")
    @patch("src.main.PubSubPublisher")
    @patch("src.main.GcsFileStorage")
    @patch("src.main._validate_location_scope")
    @patch("src.main._build_gmail_client")
    async def test_duplicate_unacked_email_keeps_poll_warning(
        self,
        mock_build: MagicMock,
        mock_validate: MagicMock,
        mock_gcs: MagicMock,
        mock_pubsub: MagicMock,
        mock_invoice_repo_cls: MagicMock,
        mock_email_repo_cls: MagicMock,
        mock_sender_repo_cls: MagicMock,
    ) -> None:
        mock_email_client = MagicMock()
        mock_email_client.connect = MagicMock()
        mock_email_client.disconnect = MagicMock()
        mock_email_client.fetch_invoice_emails = MagicMock(return_value=[_make_email()])
        mock_email_client.mark_as_read = MagicMock(return_value=False)
        mock_build.return_value = mock_email_client

        mock_gcs.return_value = MagicMock()
        mock_pubsub.return_value = MagicMock()
        mock_invoice_repo_cls.return_value = MagicMock()

        mock_email_repo = MagicMock()
        mock_email_repo.get_ingestion_by_message_id.return_value = {
            "id": "ingestion-1",
            "status": EmailIngestionStatus.completed.value,
            "mark_read_status": "failed",
        }
        mock_email_repo_cls.return_value = mock_email_repo
        mock_sender_repo = MagicMock()
        mock_sender_repo.get_effective_allowed_senders.return_value = (
            {"vendor@example.com"},
            "org",
        )
        mock_sender_repo_cls.return_value = mock_sender_repo

        settings = _make_settings_mock()
        db = MagicMock()
        account_repo = MagicMock()
        account = _make_account()

        count = await _process_account(settings, db, account_repo, account)

        assert count == 0
        account_repo.record_poll_warning.assert_called_once()
        account_repo.update_last_polled.assert_not_called()

    @pytest.mark.asyncio
    async def test_no_location_id_returns_zero(self) -> None:
        settings = _make_settings_mock()
        db = MagicMock()
        account_repo = MagicMock()
        account = _make_account(location_id="")

        count = await _process_account(settings, db, account_repo, account)

        assert count == 0

    @pytest.mark.asyncio
    @patch("src.main._build_gmail_client", side_effect=RuntimeError("decrypt fail"))
    async def test_exception_records_failure(self, mock_build: MagicMock) -> None:
        settings = _make_settings_mock()
        db = MagicMock()
        account_repo = MagicMock()
        account = _make_account()

        count = await _process_account(settings, db, account_repo, account)

        assert count == 0
        account_repo.record_failure.assert_called_once()
        call_args = account_repo.record_failure.call_args[0]
        assert call_args[0] == "acct-001"
        assert call_args[1] == "An unexpected error occurred. Will retry on the next cycle."


class TestUserFacingError:
    def test_429_rate_limit(self) -> None:
        resp = MagicMock(status_code=429)
        exc = httpx.HTTPStatusError("429", request=MagicMock(), response=resp)
        assert "rate limit" in _user_facing_error(exc).lower()

    def test_401_auth_expired(self) -> None:
        resp = MagicMock(status_code=401)
        exc = httpx.HTTPStatusError("401", request=MagicMock(), response=resp)
        msg = _user_facing_error(exc)
        assert "reconnect" in msg.lower()

    def test_403_permission_denied(self) -> None:
        resp = MagicMock(status_code=403)
        exc = httpx.HTTPStatusError("403", request=MagicMock(), response=resp)
        msg = _user_facing_error(exc)
        assert "permission" in msg.lower()

    def test_other_http_status_includes_code(self) -> None:
        resp = MagicMock(status_code=503)
        exc = httpx.HTTPStatusError("503", request=MagicMock(), response=resp)
        msg = _user_facing_error(exc)
        assert "503" in msg
        assert "https://" not in msg

    def test_timeout(self) -> None:
        exc = httpx.ReadTimeout("timed out")
        assert "timed out" in _user_facing_error(exc).lower()

    def test_connect_error(self) -> None:
        exc = httpx.ConnectError("Connection refused")
        assert "could not reach" in _user_facing_error(exc).lower()

    def test_value_error_does_not_leak_details(self) -> None:
        exc = ValueError("Invalid Fernet key: b'AQAB...'")
        msg = _user_facing_error(exc)
        assert "Fernet" not in msg
        assert "AQAB" not in msg
        assert "configuration" in msg.lower()

    def test_key_error_does_not_leak_details(self) -> None:
        exc = KeyError("access_token")
        msg = _user_facing_error(exc)
        assert "access_token" not in msg
        assert "configuration" in msg.lower()

    def test_unknown_error_is_generic(self) -> None:
        exc = RuntimeError("some internal traceback detail")
        msg = _user_facing_error(exc)
        assert "internal" not in msg
        assert "traceback" not in msg
        assert "unexpected" in msg.lower()
