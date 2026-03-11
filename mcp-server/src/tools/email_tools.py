"""Email ingestion tools -- track email intake and attachment processing."""

from __future__ import annotations

from typing import Any

from src.main import db, mcp
from shared.enums import EmailAttachmentStatus, EmailIngestionStatus
from shared.repositories.email_ingestion_repo import EmailIngestionRepository

_repo = EmailIngestionRepository(db)


@mcp.tool()
def check_email_exists(org_id: str, location_id: str, message_id: str) -> dict[str, bool]:
    """Check if an email with this Message-ID has already been ingested."""
    exists = _repo.message_id_exists(org_id, location_id, message_id)
    return {"exists": exists}


@mcp.tool()
def create_email_ingestion(
    ingestion_id: str,
    org_id: str,
    location_id: str,
    message_id: str,
    from_email: str,
    subject: str,
    attachment_count: int,
) -> dict[str, str]:
    """Create a new email ingestion record."""
    result_id = _repo.create_ingestion(
        ingestion_id=ingestion_id,
        org_id=org_id,
        location_id=location_id,
        message_id=message_id,
        from_email=from_email,
        subject=subject,
        attachment_count=attachment_count,
    )
    return {"status": "ok", "ingestion_id": result_id}


@mcp.tool()
def update_ingestion_status(
    ingestion_id: str,
    status: str,
    error_message: str | None = None,
) -> dict[str, str]:
    """Update the status of an email ingestion (received, processing, completed, failed)."""
    _repo.update_status(
        ingestion_id=ingestion_id,
        status=EmailIngestionStatus(status),
        error_message=error_message,
    )
    return {"status": "ok", "ingestion_id": ingestion_id}


@mcp.tool()
def create_email_attachment(
    attachment_id: str,
    ingestion_id: str,
    filename: str,
    invoice_id: str | None = None,
    stored_path: str | None = None,
) -> dict[str, str]:
    """Create a new email attachment record linked to an ingestion."""
    result_id = _repo.create_attachment(
        attachment_id=attachment_id,
        ingestion_id=ingestion_id,
        filename=filename,
        invoice_id=invoice_id,
        stored_path=stored_path,
    )
    return {"status": "ok", "attachment_id": result_id}


@mcp.tool()
def update_attachment_status(
    attachment_id: str,
    status: str,
    invoice_id: str | None = None,
    stored_path: str | None = None,
    error_message: str | None = None,
) -> dict[str, str]:
    """Update the status of an email attachment (pending, uploaded, processed, failed)."""
    _repo.update_attachment_status(
        attachment_id=attachment_id,
        status=EmailAttachmentStatus(status),
        invoice_id=invoice_id,
        stored_path=stored_path,
        error_message=error_message,
    )
    return {"status": "ok", "attachment_id": attachment_id}
