"""Tests for email_tools MCP wrappers."""

from __future__ import annotations

from unittest.mock import patch

import pytest

from shared.enums import EmailAttachmentStatus, EmailIngestionStatus


class TestCheckEmailExists:
    def test_returns_true_when_exists(self, mock_db):
        with patch("src.tools.email_tools._repo") as mock_repo:
            mock_repo.message_id_exists.return_value = True
            from src.tools.email_tools import check_email_exists
            result = check_email_exists(
                org_id="org-001", location_id="loc-001", message_id="<msg@example.com>"
            )

        assert result["exists"] is True
        mock_repo.message_id_exists.assert_called_once_with(
            "org-001", "loc-001", "<msg@example.com>"
        )

    def test_returns_false_when_new(self, mock_db):
        with patch("src.tools.email_tools._repo") as mock_repo:
            mock_repo.message_id_exists.return_value = False
            from src.tools.email_tools import check_email_exists
            result = check_email_exists(
                org_id="org-001", location_id="loc-001", message_id="<new@example.com>"
            )

        assert result["exists"] is False


class TestCreateEmailIngestion:
    def test_creates_ingestion(self, mock_db):
        with patch("src.tools.email_tools._repo") as mock_repo:
            mock_repo.create_ingestion.return_value = "ing-001"
            from src.tools.email_tools import create_email_ingestion
            result = create_email_ingestion(
                ingestion_id="ing-001",
                org_id="org-001",
                location_id="loc-001",
                message_id="<msg@example.com>",
                from_email="vendor@sysco.com",
                subject="Invoice #123",
                attachment_count=2,
            )

        assert result["status"] == "ok"
        assert result["ingestion_id"] == "ing-001"
        mock_repo.create_ingestion.assert_called_once()


class TestUpdateIngestionStatus:
    def test_updates_status(self, mock_db):
        with patch("src.tools.email_tools._repo") as mock_repo:
            from src.tools.email_tools import update_ingestion_status
            result = update_ingestion_status(
                ingestion_id="ing-001", status="completed"
            )

        assert result["status"] == "ok"
        mock_repo.update_status.assert_called_once_with(
            ingestion_id="ing-001",
            status=EmailIngestionStatus.completed,
            error_message=None,
        )

    def test_updates_status_with_error(self, mock_db):
        with patch("src.tools.email_tools._repo") as mock_repo:
            from src.tools.email_tools import update_ingestion_status
            result = update_ingestion_status(
                ingestion_id="ing-001",
                status="failed",
                error_message="IMAP timeout",
            )

        mock_repo.update_status.assert_called_once_with(
            ingestion_id="ing-001",
            status=EmailIngestionStatus.failed,
            error_message="IMAP timeout",
        )


class TestCreateEmailAttachment:
    def test_creates_attachment(self, mock_db):
        with patch("src.tools.email_tools._repo") as mock_repo:
            mock_repo.create_attachment.return_value = "att-001"
            from src.tools.email_tools import create_email_attachment
            result = create_email_attachment(
                attachment_id="att-001",
                ingestion_id="ing-001",
                filename="invoice.pdf",
                invoice_id="inv-001",
                stored_path="invoices/inv-001/invoice.pdf",
            )

        assert result["status"] == "ok"
        assert result["attachment_id"] == "att-001"

    def test_creates_attachment_minimal(self, mock_db):
        with patch("src.tools.email_tools._repo") as mock_repo:
            mock_repo.create_attachment.return_value = "att-002"
            from src.tools.email_tools import create_email_attachment
            result = create_email_attachment(
                attachment_id="att-002",
                ingestion_id="ing-001",
                filename="invoice2.pdf",
            )

        assert result["status"] == "ok"
        mock_repo.create_attachment.assert_called_once_with(
            attachment_id="att-002",
            ingestion_id="ing-001",
            filename="invoice2.pdf",
            invoice_id=None,
            stored_path=None,
        )


class TestUpdateAttachmentStatus:
    def test_updates_status(self, mock_db):
        with patch("src.tools.email_tools._repo") as mock_repo:
            from src.tools.email_tools import update_attachment_status
            result = update_attachment_status(
                attachment_id="att-001",
                status="queued",
                invoice_id="inv-001",
            )

        assert result["status"] == "ok"
        mock_repo.update_attachment_status.assert_called_once_with(
            attachment_id="att-001",
            status=EmailAttachmentStatus.queued,
            invoice_id="inv-001",
            stored_path=None,
            error_message=None,
        )

    def test_updates_status_with_error(self, mock_db):
        with patch("src.tools.email_tools._repo") as mock_repo:
            from src.tools.email_tools import update_attachment_status
            result = update_attachment_status(
                attachment_id="att-001",
                status="failed",
                error_message="Corrupt PDF",
            )

        mock_repo.update_attachment_status.assert_called_once_with(
            attachment_id="att-001",
            status=EmailAttachmentStatus.failed,
            invoice_id=None,
            stored_path=None,
            error_message="Corrupt PDF",
        )
