"""Repository for email_ingestions and email_attachments tables.

Tracks which emails have been processed (dedup via message_id) and
links each PDF attachment to an invoice row.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

from shared.db import SupabaseClientManager
from shared.enums import EmailAttachmentStatus, EmailIngestionStatus

logger = logging.getLogger(__name__)

INGESTION_TABLE = "email_ingestions"
ATTACHMENT_TABLE = "email_attachments"


class EmailIngestionRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def get_ingestion_by_message_id(
        self, org_id: str, location_id: str, message_id: str
    ) -> dict[str, Any] | None:
        """Return the ingestion row for a Message-ID if it already exists."""
        response = (
            self._db.client.table(INGESTION_TABLE)
            .select("id, status, mark_read_status")
            .eq("org_id", org_id)
            .eq("location_id", location_id)
            .eq("message_id", message_id)
            .maybe_single()
            .execute()
        )
        if response is None or response.data is None:
            return None
        return response.data  # type: ignore[return-value]

    def message_id_exists(self, org_id: str, location_id: str, message_id: str) -> bool:
        """Check if an email with this Message-ID has already been ingested."""
        return (
            self.get_ingestion_by_message_id(org_id, location_id, message_id)
            is not None
        )

    def create_ingestion(
        self,
        ingestion_id: str,
        org_id: str,
        location_id: str,
        message_id: str,
        from_email: str,
        subject: str,
        attachment_count: int,
    ) -> str:
        """Insert a new email_ingestions row. Returns the ingestion ID."""
        now = datetime.now(UTC).isoformat()
        data: dict[str, Any] = {
            "id": ingestion_id,
            "org_id": org_id,
            "location_id": location_id,
            "message_id": message_id,
            "from_email": from_email,
            "subject": subject,
            "status": EmailIngestionStatus.received.value,
            "mark_read_status": "pending",
            "attachment_count": attachment_count,
            "received_at": now,
        }
        self._db.client.table(INGESTION_TABLE).insert(data).execute()
        logger.info("Created email ingestion %s (message_id=%s)", ingestion_id, message_id)
        return ingestion_id

    def update_status(
        self,
        ingestion_id: str,
        status: EmailIngestionStatus,
        error_message: str | None = None,
    ) -> None:
        data: dict[str, Any] = {"status": status.value}
        if error_message is not None:
            data["error_message"] = error_message
        if status == EmailIngestionStatus.completed:
            data["processed_at"] = datetime.now(UTC).isoformat()
        self._db.client.table(INGESTION_TABLE).update(data).eq(
            "id", ingestion_id
        ).execute()

    def record_mark_read_success(self, ingestion_id: str) -> None:
        timestamp = datetime.now(UTC).isoformat()
        self._db.client.table(INGESTION_TABLE).update(
            {
                "mark_read_status": "completed",
                "mark_read_error": None,
                "marked_read_at": timestamp,
            }
        ).eq("id", ingestion_id).execute()

    def record_mark_read_failure(self, ingestion_id: str, error_message: str) -> None:
        self._db.client.table(INGESTION_TABLE).update(
            {
                "mark_read_status": "failed",
                "mark_read_error": error_message[:500],
                "marked_read_at": None,
            }
        ).eq("id", ingestion_id).execute()

    def create_attachment(
        self,
        attachment_id: str,
        ingestion_id: str,
        filename: str,
        invoice_id: str | None = None,
        stored_path: str | None = None,
        status: EmailAttachmentStatus = EmailAttachmentStatus.pending,
    ) -> str:
        """Insert a new email_attachments row. Returns the attachment ID."""
        data: dict[str, Any] = {
            "id": attachment_id,
            "email_ingestion_id": ingestion_id,
            "filename": filename,
            "status": status.value,
        }
        if invoice_id is not None:
            data["invoice_id"] = invoice_id
        if stored_path is not None:
            data["stored_path"] = stored_path
        self._db.client.table(ATTACHMENT_TABLE).insert(data).execute()
        logger.info("Created email attachment %s (%s)", attachment_id, filename)
        return attachment_id

    def update_attachment_status(
        self,
        attachment_id: str,
        status: EmailAttachmentStatus,
        invoice_id: str | None = None,
        stored_path: str | None = None,
        error_message: str | None = None,
    ) -> None:
        data: dict[str, Any] = {"status": status.value}
        if invoice_id is not None:
            data["invoice_id"] = invoice_id
        if stored_path is not None:
            data["stored_path"] = stored_path
        if error_message is not None:
            data["error_message"] = error_message
        self._db.client.table(ATTACHMENT_TABLE).update(data).eq(
            "id", attachment_id
        ).execute()
