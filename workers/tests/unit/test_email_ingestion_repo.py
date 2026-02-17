from __future__ import annotations

from unittest.mock import MagicMock

from src.domain.enums import EmailAttachmentStatus, EmailIngestionStatus
from src.repositories.email_ingestion_repo import EmailIngestionRepository


def _make_repo() -> tuple[EmailIngestionRepository, MagicMock]:
    db = MagicMock()
    return EmailIngestionRepository(db), db


class TestEmailIngestionRepository:
    def test_message_id_exists_returns_true_when_found(self) -> None:
        repo, db = _make_repo()
        response = MagicMock()
        response.data = {"id": "existing-id"}
        (
            db.client.table.return_value
            .select.return_value
            .eq.return_value
            .eq.return_value
            .eq.return_value
            .maybe_single.return_value
            .execute.return_value
        ) = response

        assert (
            repo.message_id_exists(
                "org-001", "loc-001", "<test@example.com>"
            )
            is True
        )

    def test_message_id_exists_returns_false_when_not_found(self) -> None:
        repo, db = _make_repo()
        response = MagicMock()
        response.data = None
        (
            db.client.table.return_value
            .select.return_value
            .eq.return_value
            .eq.return_value
            .eq.return_value
            .maybe_single.return_value
            .execute.return_value
        ) = response

        assert (
            repo.message_id_exists(
                "org-001", "loc-001", "<test@example.com>"
            )
            is False
        )

    def test_create_ingestion_inserts_row(self) -> None:
        repo, db = _make_repo()

        result = repo.create_ingestion(
            ingestion_id="ing-001",
            org_id="org-001",
            location_id="loc-001",
            message_id="<test@example.com>",
            from_email="vendor@example.com",
            subject="Invoice Upload",
            attachment_count=2,
        )

        assert result == "ing-001"
        db.client.table.return_value.insert.assert_called_once()
        insert_data = db.client.table.return_value.insert.call_args[0][0]
        assert insert_data["id"] == "ing-001"
        assert insert_data["org_id"] == "org-001"
        assert insert_data["location_id"] == "loc-001"
        assert insert_data["message_id"] == "<test@example.com>"
        assert insert_data["status"] == EmailIngestionStatus.received.value
        assert insert_data["attachment_count"] == 2

    def test_update_status_sets_processed_at_on_completed(self) -> None:
        repo, db = _make_repo()

        repo.update_status("ing-001", EmailIngestionStatus.completed)

        update_data = (
            db.client.table.return_value
            .update.call_args[0][0]
        )
        assert update_data["status"] == "completed"
        assert "processed_at" in update_data

    def test_update_status_does_not_set_processed_at_on_failed(self) -> None:
        repo, db = _make_repo()

        repo.update_status(
            "ing-001", EmailIngestionStatus.failed, error_message="IMAP error"
        )

        update_data = (
            db.client.table.return_value
            .update.call_args[0][0]
        )
        assert update_data["status"] == "failed"
        assert update_data["error_message"] == "IMAP error"
        assert "processed_at" not in update_data

    def test_create_attachment_inserts_row(self) -> None:
        repo, db = _make_repo()

        result = repo.create_attachment(
            attachment_id="att-001",
            ingestion_id="ing-001",
            filename="invoice.pdf",
        )

        assert result == "att-001"
        insert_data = db.client.table.return_value.insert.call_args[0][0]
        assert insert_data["id"] == "att-001"
        assert insert_data["email_ingestion_id"] == "ing-001"
        assert insert_data["filename"] == "invoice.pdf"
        assert insert_data["status"] == EmailAttachmentStatus.pending.value

    def test_update_attachment_status_with_all_fields(self) -> None:
        repo, db = _make_repo()

        repo.update_attachment_status(
            attachment_id="att-001",
            status=EmailAttachmentStatus.queued,
            invoice_id="inv-001",
            stored_path="invoices/inv-001/invoice.pdf",
        )

        update_data = (
            db.client.table.return_value
            .update.call_args[0][0]
        )
        assert update_data["status"] == "queued"
        assert update_data["invoice_id"] == "inv-001"
        assert update_data["stored_path"] == "invoices/inv-001/invoice.pdf"
