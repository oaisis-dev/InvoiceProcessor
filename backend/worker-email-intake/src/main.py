"""Email intake worker Cloud Run job entry point.

Runs on a cron schedule (every 5 minutes). Polls email accounts for invoice
emails, extracts PDF attachments, uploads them to GCS, creates invoice rows in
Supabase, and publishes Pub/Sub messages to trigger processing.

Supports two modes:
  1. DB-driven (preferred) - reads ``email_accounts`` table for OAuth-connected
     accounts and polls each one.
  2. Legacy env-var - falls back to a single IMAP account configured via
     ``EMAIL_USER`` / ``EMAIL_PASS`` environment variables.

Duplicate prevention:
- Rolling date window (SINCE / ``after:`` query) limits the search.
- DB message_id dedupe prevents re-processing the same email.

Usage:
    python -m src.main
"""

from __future__ import annotations

import asyncio
import hashlib
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from shared.db import SupabaseClientManager
from shared.enums import (
    EmailAttachmentStatus,
    EmailIngestionStatus,
    InvoiceStatus,
    Source,
)
from shared.repositories.email_account_repo import EmailAccountRepository
from shared.repositories.email_ingestion_repo import EmailIngestionRepository
from shared.repositories.email_sender_repo import EmailSenderRepository
from shared.repositories.invoice_repo import InvoiceRepository

from src.adapters.gcs_storage import GcsFileStorage
from src.adapters.pubsub_publisher import PubSubPublisher
from src.config import Settings, get_settings
from src.domain.events import PubSubMessage
from src.email_discovery import (
    DISCOVERY_SUBJECT_KEYWORDS,
    matches_discovery_subject,
    normalize_email_address,
)
from src.email_provider_strategy import (
    EmailProviderRegistry,
    GmailEmailProviderStrategy,
    LegacyImapEmailProviderStrategy,
    MicrosoftGraphEmailProviderStrategy,
    UnsupportedEmailProviderError,
)
from src.email_provider_strategy import (
    build_gmail_email_client as _build_gmail_client,
)
from src.email_provider_strategy import (
    build_legacy_imap_client as _build_legacy_imap_client,
)
from src.email_provider_strategy import (
    build_microsoft_email_client as _build_microsoft_client,
)
from src.ports.email_client import EmailClient, InvoiceEmail
from src.utils.logging import get_logger, setup_logging

logger = get_logger(__name__)


def _user_facing_error(exc: Exception) -> str:
    """Return a safe, user-visible error message — no URLs, tokens, or internals."""
    if isinstance(exc, httpx.HTTPStatusError):
        code = exc.response.status_code
        if code == 429:
            return "Email provider rate limit exceeded. Will retry on the next cycle."
        if code == 401:
            return "Authentication expired. Please reconnect your email account."
        if code == 403:
            return "Permission denied by email provider. Please reconnect your account."
        return f"Email provider returned an error (HTTP {code}). Will retry on the next cycle."
    if isinstance(exc, httpx.TimeoutException):
        return "Email provider request timed out. Will retry on the next cycle."
    if isinstance(exc, httpx.ConnectError):
        return "Could not reach email provider. Will retry on the next cycle."
    if isinstance(exc, (ValueError, KeyError)):
        return "Account configuration error. Please reconnect your email account."
    return "An unexpected error occurred. Will retry on the next cycle."


@dataclass(frozen=True)
class EmailPollResult:
    queued_count: int = 0
    attachment_failures: int = 0
    email_failures: int = 0
    mark_read_failures: int = 0
    recommended_sender_count: int = 0

    def merge(self, other: EmailPollResult) -> EmailPollResult:
        return EmailPollResult(
            queued_count=self.queued_count + other.queued_count,
            attachment_failures=self.attachment_failures + other.attachment_failures,
            email_failures=self.email_failures + other.email_failures,
            mark_read_failures=self.mark_read_failures + other.mark_read_failures,
            recommended_sender_count=self.recommended_sender_count + other.recommended_sender_count,
        )

    @property
    def has_warnings(self) -> bool:
        return (
            self.attachment_failures > 0
            or self.email_failures > 0
            or self.mark_read_failures > 0
        )

    def warning_message(self) -> str | None:
        parts: list[str] = []
        if self.email_failures:
            parts.append(f"{self.email_failures} email processing failure(s)")
        if self.attachment_failures:
            parts.append(f"{self.attachment_failures} attachment failure(s)")
        if self.mark_read_failures:
            parts.append(f"{self.mark_read_failures} mark-as-read failure(s)")
        if not parts:
            return None
        return "; ".join(parts)


class EmailIntakeWorker:
    """Orchestrates the email-to-invoice ingestion flow."""

    def __init__(
        self,
        email_client: EmailClient,
        storage: GcsFileStorage,
        publisher: PubSubPublisher,
        invoice_repo: InvoiceRepository,
        email_repo: EmailIngestionRepository,
        sender_repo: EmailSenderRepository,
        org_id: str,
        location_id: str,
        email_account_id: str | None = None,
        dedupe_window_hours: int = 72,
        gcs_bucket_prefix: str = "invoices",
        db: SupabaseClientManager | None = None,
    ) -> None:
        self._email_client = email_client
        self._storage = storage
        self._publisher = publisher
        self._invoice_repo = invoice_repo
        self._email_repo = email_repo
        self._sender_repo = sender_repo
        self._org_id = org_id
        self._location_id = location_id
        self._email_account_id = email_account_id
        self._dedupe_window_hours = dedupe_window_hours
        self._gcs_prefix = gcs_bucket_prefix
        self._db = db

    def _check_subscription_limit(self) -> bool:
        """Return True if the org can still upload invoices, False if limit reached."""
        if self._db is None:
            return True  # No DB reference — skip check (backwards compat)
        try:
            result = self._db.client.rpc(
                "get_subscription_usage", {"p_org_id": self._org_id}
            ).execute()
            rows = result.data
            if not rows:
                return True
            row = rows[0] if isinstance(rows, list) else rows
            monthly_count = int(row.get("monthly_invoice_count", 0))
            monthly_limit = int(row.get("monthly_invoice_limit", 9999))
            status = row.get("subscription_status", "active")
            grace_end = row.get("grace_period_end")
            # Soft-blocked: past_due and grace period expired
            if status == "past_due" and grace_end:
                if datetime.fromisoformat(grace_end.replace("Z", "+00:00")) <= datetime.now(UTC):
                    return False
            return monthly_count < monthly_limit
        except Exception as exc:
            logger.warning("Subscription check failed (allowing upload): %s", exc)
            return True

    async def run(self, lookback_days: int) -> EmailPollResult:
        """Execute one polling cycle and return a health-aware result summary."""
        allowed_senders, allowlist_scope = self._sender_repo.get_effective_allowed_senders(
            self._org_id, self._location_id
        )
        logger.info(
            "Starting email intake (org=%s location=%s allowlist_scope=%s, lookback=%d days)",
            self._org_id,
            self._location_id,
            allowlist_scope,
            lookback_days,
        )

        self._email_client.connect()
        try:
            emails = self._email_client.fetch_invoice_emails(
                DISCOVERY_SUBJECT_KEYWORDS, lookback_days
            )
            total_result = EmailPollResult()
            for email_msg in emails:
                total_result = total_result.merge(
                    await self._process_email(email_msg, allowed_senders)
                )

            logger.info(
                "Email intake complete: %d invoices queued "
                "(%d attachment failures, %d email failures, "
                "%d mark-read failures, %d sender recommendations)",
                total_result.queued_count,
                total_result.attachment_failures,
                total_result.email_failures,
                total_result.mark_read_failures,
                total_result.recommended_sender_count,
            )
            return total_result
        finally:
            self._email_client.disconnect()

    async def _process_email(
        self, email_msg: InvoiceEmail, allowed_senders: set[str]
    ) -> EmailPollResult:
        """Process a single email and return the outcome summary for it."""
        normalized_sender = normalize_email_address(email_msg.from_email)
        matches_discovery = matches_discovery_subject(email_msg.subject)

        if not allowed_senders:
            if not matches_discovery:
                logger.debug(
                    "Skipping email %s because its subject did not match discovery keywords",
                    email_msg.message_id,
                )
                return EmailPollResult()
            if self._record_sender_recommendation(email_msg, normalized_sender):
                logger.info(
                    "Recorded candidate sender %s for discovery-only email %s",
                    normalized_sender,
                    email_msg.message_id,
                )
                return EmailPollResult(recommended_sender_count=1)
            return EmailPollResult()

        if normalized_sender not in allowed_senders:
            if not matches_discovery:
                logger.debug(
                    (
                        "Skipping unapproved sender %s for message %s because "
                        "the subject did not match discovery keywords"
                    ),
                    normalized_sender,
                    email_msg.message_id,
                )
                return EmailPollResult()
            if self._record_sender_recommendation(email_msg, normalized_sender):
                logger.info(
                    "Skipping unapproved sender %s for message %s",
                    normalized_sender,
                    email_msg.message_id,
                )
                return EmailPollResult(recommended_sender_count=1)
            return EmailPollResult()

        existing_ingestion = self._email_repo.get_ingestion_by_message_id(
            self._org_id, self._location_id, email_msg.message_id
        )
        if existing_ingestion:
            logger.info(
                "Skipping duplicate email (message_id=%s)", email_msg.message_id
            )
            return self._handle_duplicate_email(existing_ingestion, email_msg)

        ingestion_id = str(uuid.uuid4())
        self._email_repo.create_ingestion(
            ingestion_id=ingestion_id,
            org_id=self._org_id,
            location_id=self._location_id,
            message_id=email_msg.message_id,
            from_email=email_msg.from_email,
            subject=email_msg.subject,
            attachment_count=len(email_msg.attachments),
        )

        queued_count = 0
        attachment_failures = 0
        try:
            for attachment in email_msg.attachments:
                invoice_id = str(uuid.uuid4())
                attachment_id = str(uuid.uuid4())
                stored_path = f"{self._gcs_prefix}/{invoice_id}/{attachment.filename}"

                self._email_repo.create_attachment(
                    attachment_id=attachment_id,
                    ingestion_id=ingestion_id,
                    filename=attachment.filename,
                    status=EmailAttachmentStatus.pending,
                )

                try:
                    file_hash = hashlib.sha256(attachment.content).hexdigest()
                    uploaded_after = (
                        datetime.now(UTC) - timedelta(hours=self._dedupe_window_hours)
                    ).isoformat()
                    duplicate_invoice_id = self._invoice_repo.find_recent_by_file_hash(
                        org_id=self._org_id,
                        location_id=self._location_id,
                        file_hash=file_hash,
                        uploaded_after=uploaded_after,
                    )

                    if duplicate_invoice_id:
                        logger.info(
                            "Skipping duplicate attachment %s (matches invoice=%s)",
                            attachment.filename,
                            duplicate_invoice_id,
                        )
                        self._email_repo.update_attachment_status(
                            attachment_id=attachment_id,
                            status=EmailAttachmentStatus.skipped,
                            error_message=(
                                "Skipped duplicate upload by file hash "
                                f"(existing invoice {duplicate_invoice_id})"
                            ),
                        )
                        continue

                    # Subscription limit check
                    if not self._check_subscription_limit():
                        logger.warning(
                            "Subscription limit reached for org %s — skipping %s",
                            self._org_id,
                            attachment.filename,
                        )
                        self._email_repo.update_attachment_status(
                            attachment_id=attachment_id,
                            status=EmailAttachmentStatus.skipped,
                            error_message="subscription_limit_reached",
                        )
                        continue

                    await self._storage.upload(
                        stored_path, attachment.content, "application/pdf"
                    )

                    self._invoice_repo.insert(
                        invoice_id=invoice_id,
                        org_id=self._org_id,
                        original_filename=attachment.filename,
                        stored_path=stored_path,
                        source=Source.email.value,
                        status=InvoiceStatus.queued.value,
                        location_id=self._location_id,
                        file_hash=file_hash,
                    )

                    await self._publisher.publish(
                        PubSubMessage(
                            invoice_id=invoice_id,
                            org_id=self._org_id,
                            attempt=1,
                            source=Source.email.value,
                        )
                    )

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
                    attachment_failures += 1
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

            mark_read_failures = 0
            if not self._email_client.mark_as_read(email_msg.uid):
                mark_read_failures = 1
                self._email_repo.record_mark_read_failure(
                    ingestion_id,
                    "Processed email could not be marked as read. The worker will retry.",
                )
                logger.warning(
                    "Processed email %s but failed to mark it as read",
                    email_msg.message_id,
                )
            else:
                self._email_repo.record_mark_read_success(ingestion_id)

            self._email_repo.update_status(
                ingestion_id, EmailIngestionStatus.completed
            )
            return EmailPollResult(
                queued_count=queued_count,
                attachment_failures=attachment_failures,
                mark_read_failures=mark_read_failures,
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
            return EmailPollResult(
                queued_count=queued_count,
                attachment_failures=attachment_failures,
                email_failures=1,
            )

    def _handle_duplicate_email(
        self,
        existing_ingestion: dict[str, Any],
        email_msg: InvoiceEmail,
    ) -> EmailPollResult:
        ingestion_id = str(existing_ingestion["id"])
        ingestion_status = str(existing_ingestion.get("status") or "")
        mark_read_status = str(existing_ingestion.get("mark_read_status") or "pending")

        if (
            ingestion_status == EmailIngestionStatus.completed.value
            and mark_read_status != "completed"
        ):
            if self._email_client.mark_as_read(email_msg.uid):
                self._email_repo.record_mark_read_success(ingestion_id)
                logger.info(
                    "Recovered duplicate email acknowledgement (message_id=%s)",
                    email_msg.message_id,
                )
                return EmailPollResult()

            self._email_repo.record_mark_read_failure(
                ingestion_id,
                "Processed email could not be marked as read. The worker will retry.",
            )
            logger.warning(
                "Duplicate email %s still cannot be marked as read",
                email_msg.message_id,
            )
            return EmailPollResult(mark_read_failures=1)

        if ingestion_status != EmailIngestionStatus.completed.value:
            logger.warning(
                "Duplicate email %s maps to unresolved ingestion status %s",
                email_msg.message_id,
                ingestion_status,
            )
            return EmailPollResult(email_failures=1)

        return EmailPollResult()

    def _record_sender_recommendation(
        self, email_msg: InvoiceEmail, normalized_sender: str
    ) -> bool:
        recorded = self._sender_repo.upsert_sender_recommendation(
            org_id=self._org_id,
            location_id=self._location_id,
            email_account_id=self._email_account_id,
            message_id=email_msg.message_id,
            sender_email=normalized_sender,
            sender_name=None,
            sample_subject=email_msg.subject,
        )
        return bool(recorded)


# ---------------------------------------------------------------------------
# Multi-account orchestration
# ---------------------------------------------------------------------------


def _validate_location_scope(
    db: SupabaseClientManager, org_id: str, location_id: str
) -> None:
    location_query = (
        db.client.table("locations")
        .select("id, org_id, is_active, intake_enabled")
        .eq("id", location_id)
        .eq("org_id", org_id)
        .maybe_single()
        .execute()
    )

    row: dict[str, object] | None = (
        location_query.data if location_query else None
    )  # type: ignore[assignment]
    if not row:
        raise ValueError(
            f"Invalid email intake scope. location_id={location_id} is not in org_id={org_id}"
        )
    if row.get("is_active") is not True:
        raise ValueError(
            f"Email intake location is inactive. location_id={location_id}"
        )
    if row.get("intake_enabled") is not True:
        raise ValueError(f"Email intake disabled for location_id={location_id}")


def _get_email_provider_registry() -> EmailProviderRegistry:
    return EmailProviderRegistry(
        db_strategies=(
            GmailEmailProviderStrategy(client_builder=_build_gmail_client),
            MicrosoftGraphEmailProviderStrategy(
                client_builder=_build_microsoft_client
            ),
        ),
        legacy_strategy=LegacyImapEmailProviderStrategy(
            client_builder=_build_legacy_imap_client
        ),
    )


async def _process_account(
    settings: Settings,
    db: SupabaseClientManager,
    account_repo: EmailAccountRepository,
    account: dict[str, Any],
) -> int:
    """Poll a single configured email account. Returns invoices queued."""
    account_id: str = account["id"]
    org_id: str = account["org_id"]
    provider: str = account["provider"]
    email_address: str = account["email_address"]

    logger.info(
        "Processing email account %s (%s, provider=%s, org=%s)",
        account_id,
        email_address,
        provider,
        org_id,
    )

    try:
        runtime = _get_email_provider_registry().build_runtime_from_account(
            settings, account_repo, account
        )
    except UnsupportedEmailProviderError:
        logger.warning("Unsupported provider %r - skipping", provider)
        return 0
    except Exception as exc:
        logger.error(
            "Failed to prepare email account %s (%s): %s",
            account_id,
            email_address,
            exc,
        )
        account_repo.record_failure(account_id, _user_facing_error(exc))
        return 0

    if not runtime.location_id:
        logger.warning("Email account %s has no location_id - skipping", account_id)
        return 0

    try:
        _validate_location_scope(db, runtime.org_id, runtime.location_id)

        storage = GcsFileStorage(settings.gcs_bucket_name, settings.gcp_project_id)
        publisher = PubSubPublisher(settings.gcp_project_id, settings.pubsub_topic)
        invoice_repo = InvoiceRepository(db)
        email_repo = EmailIngestionRepository(db)
        sender_repo = EmailSenderRepository(db)

        worker = EmailIntakeWorker(
            email_client=runtime.email_client,
            storage=storage,
            publisher=publisher,
            invoice_repo=invoice_repo,
            email_repo=email_repo,
            sender_repo=sender_repo,
            org_id=runtime.org_id,
            location_id=runtime.location_id,
            email_account_id=runtime.account_id,
            dedupe_window_hours=runtime.dedupe_window_hours,
            db=db,
        )

        result = await worker.run(settings.email_lookback_days)
        if runtime.account_id is not None:
            warning_message = result.warning_message()
            if warning_message:
                account_repo.record_poll_warning(runtime.account_id, warning_message)
            else:
                account_repo.update_last_polled(runtime.account_id)
        return result.queued_count

    except Exception as exc:
        logger.error(
            "Failed to process email account %s (%s): %s",
            account_id,
            email_address,
            exc,
        )
        account_repo.record_failure(account_id, _user_facing_error(exc))
        return 0


def _build_legacy_worker(settings: Settings) -> EmailIntakeWorker:
    """Wire up the legacy IMAP worker through the provider strategy registry."""
    db = SupabaseClientManager(settings.supabase_url, settings.supabase_secret_key)
    runtime = _get_email_provider_registry().build_legacy_runtime(settings)
    _validate_location_scope(db, runtime.org_id, runtime.location_id)

    storage = GcsFileStorage(settings.gcs_bucket_name, settings.gcp_project_id)
    publisher = PubSubPublisher(settings.gcp_project_id, settings.pubsub_topic)
    invoice_repo = InvoiceRepository(db)
    email_repo = EmailIngestionRepository(db)
    sender_repo = EmailSenderRepository(db)

    return EmailIntakeWorker(
        email_client=runtime.email_client,
        storage=storage,
        publisher=publisher,
        invoice_repo=invoice_repo,
        email_repo=email_repo,
        sender_repo=sender_repo,
        org_id=runtime.org_id,
        location_id=runtime.location_id,
        email_account_id=runtime.account_id,
        dedupe_window_hours=runtime.dedupe_window_hours,
    )


async def main() -> None:
    settings = get_settings()
    setup_logging(settings.log_level)
    logger.info("Email intake worker starting")

    db = SupabaseClientManager(settings.supabase_url, settings.supabase_secret_key)
    account_repo = EmailAccountRepository(db)
    accounts = account_repo.get_active_accounts()

    if accounts:
        total = 0
        for account in accounts:
            total += await _process_account(settings, db, account_repo, account)
        logger.info(
            "Email intake finished: %d invoices queued across %d accounts",
            total,
            len(accounts),
        )
    elif settings.email_user and settings.email_pass:
        logger.info("No DB accounts found - falling back to legacy IMAP mode")
        worker = _build_legacy_worker(settings)
        result = await worker.run(settings.email_lookback_days)
        logger.info(
            "Email intake finished (legacy): %d invoices queued",
            result.queued_count,
        )
    else:
        logger.info("No email accounts configured - nothing to poll")


if __name__ == "__main__":
    asyncio.run(main())
