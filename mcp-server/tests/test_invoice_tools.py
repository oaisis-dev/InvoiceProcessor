"""Tests for invoice_tools MCP wrappers."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, UTC
from unittest.mock import MagicMock, patch

import pytest


def _sample_record():
    """Return a mock InvoiceRecord-like object."""
    @dataclass
    class FakeRecord:
        id: str = "inv-001"
        org_id: str = "org-001"
        status: str = "queued"
        source: str = "web_upload"
        original_filename: str = "test.pdf"
        stored_path: str = "invoices/inv-001/test.pdf"
        file_hash: str = "abc123"
        location_id: str | None = None
        processing_stage: str | None = None
        vendor_name: str = "Sysco"
        invoice_number: str = "INV-123"
        invoice_date: str = "2025-01-15"
        total_amount: float = 1234.56
        metadata: dict = field(default_factory=dict)
        raw_text: str = ""
        confidence_scores: dict = field(default_factory=dict)
        error_message: str | None = None
        progress: int = 0
        pdf_bytes: bytes | None = None
        page_texts: list | None = None
        uploaded_at: datetime | None = None
        processed_at: datetime | None = None
        has_total_mismatch: bool = False
        is_non_invoice: bool = False
        duplicate_status: str = "unchecked"
        duplicate_of: str | None = None
        duplicate_group_id: str | None = None
    return FakeRecord()


class TestGetInvoice:
    def test_returns_invoice_dict(self, mock_db):
        record = _sample_record()
        with patch("src.tools.invoice_tools._repo") as mock_repo:
            mock_repo.get_by_id.return_value = record
            from src.tools.invoice_tools import get_invoice
            result = get_invoice("inv-001")

        assert result["id"] == "inv-001"
        assert result["vendor_name"] == "Sysco"
        assert "pdf_bytes" not in result
        assert "page_texts" not in result

    def test_returns_error_when_not_found(self, mock_db):
        with patch("src.tools.invoice_tools._repo") as mock_repo:
            mock_repo.get_by_id.return_value = None
            from src.tools.invoice_tools import get_invoice
            result = get_invoice("nonexistent")

        assert "error" in result

    def test_converts_datetimes_to_iso(self, mock_db):
        record = _sample_record()
        record.uploaded_at = datetime(2025, 1, 15, 10, 30, tzinfo=UTC)
        record.processed_at = datetime(2025, 1, 15, 11, 0, tzinfo=UTC)
        with patch("src.tools.invoice_tools._repo") as mock_repo:
            mock_repo.get_by_id.return_value = record
            from src.tools.invoice_tools import get_invoice
            result = get_invoice("inv-001")

        assert "2025-01-15" in result["uploaded_at"]
        assert "2025-01-15" in result["processed_at"]


class TestSaveInvoiceResult:
    def test_saves_and_returns_ok(self, mock_db):
        with patch("src.tools.invoice_tools._repo") as mock_repo:
            from src.tools.invoice_tools import save_invoice_result
            result = save_invoice_result(
                invoice_id="inv-001",
                status="ready_for_review",
                vendor_name="Sysco",
                metadata={"key": "value"},
            )

        assert result["status"] == "ok"
        mock_repo.store_extraction_results.assert_called_once()
        mock_repo.update_status.assert_called_once()
        mock_repo.set_processed_at.assert_called_once()

    def test_skips_extraction_without_metadata(self, mock_db):
        with patch("src.tools.invoice_tools._repo") as mock_repo:
            from src.tools.invoice_tools import save_invoice_result
            result = save_invoice_result(invoice_id="inv-001", status="failed")

        mock_repo.store_extraction_results.assert_not_called()
        mock_repo.update_status.assert_called_once()


class TestQueryInvoices:
    def test_returns_list_of_dicts(self, mock_db):
        fake_data = [
            {"id": "inv-001", "status": "queued", "vendor_name": "Sysco"},
            {"id": "inv-002", "status": "processing", "vendor_name": "US Foods"},
        ]
        chain = mock_db.client.table.return_value.select.return_value
        chain.eq.return_value.order.return_value.limit.return_value.execute.return_value.data = fake_data

        from src.tools.invoice_tools import query_invoices
        result = query_invoices(org_id="org-001")

        assert len(result) == 2
        assert result[0]["id"] == "inv-001"
        mock_db.client.table.assert_called_with("invoices")

    def test_filters_by_status(self, mock_db):
        chain = mock_db.client.table.return_value.select.return_value
        eq1 = chain.eq.return_value
        eq2 = eq1.eq.return_value
        eq2.order.return_value.limit.return_value.execute.return_value.data = []

        from src.tools.invoice_tools import query_invoices
        result = query_invoices(org_id="org-001", status="failed")

        assert result == []
        # Second .eq() call is the status filter
        eq1.eq.assert_called_once_with("status", "failed")

    def test_filters_by_vendor_name(self, mock_db):
        chain = mock_db.client.table.return_value.select.return_value
        eq1 = chain.eq.return_value
        ilike = eq1.ilike.return_value
        ilike.order.return_value.limit.return_value.execute.return_value.data = []

        from src.tools.invoice_tools import query_invoices
        result = query_invoices(org_id="org-001", vendor_name="Sysco")

        assert result == []
        eq1.ilike.assert_called_once_with("vendor_name", "%Sysco%")

    def test_returns_empty_list_when_no_data(self, mock_db):
        chain = mock_db.client.table.return_value.select.return_value
        chain.eq.return_value.order.return_value.limit.return_value.execute.return_value.data = None

        from src.tools.invoice_tools import query_invoices
        result = query_invoices(org_id="org-001")

        assert result == []


class TestCreateInvoice:
    def test_creates_and_returns_ok(self, mock_db):
        with patch("src.tools.invoice_tools._repo") as mock_repo:
            from src.tools.invoice_tools import create_invoice
            result = create_invoice(
                invoice_id="inv-001",
                org_id="org-001",
                original_filename="invoice.pdf",
                stored_path="invoices/inv-001/invoice.pdf",
                source="email",
                location_id="loc-001",
                file_hash="deadbeef",
            )

        assert result["status"] == "ok"
        assert result["invoice_id"] == "inv-001"
        mock_repo.insert.assert_called_once_with(
            invoice_id="inv-001",
            org_id="org-001",
            original_filename="invoice.pdf",
            stored_path="invoices/inv-001/invoice.pdf",
            source="email",
            status="queued",
            location_id="loc-001",
            file_hash="deadbeef",
        )


class TestFindRecentByFileHash:
    def test_returns_match_id(self, mock_db):
        with patch("src.tools.invoice_tools._repo") as mock_repo:
            mock_repo.find_recent_by_file_hash.return_value = "inv-existing"
            from src.tools.invoice_tools import find_recent_by_file_hash
            result = find_recent_by_file_hash(
                org_id="org-001",
                location_id="loc-001",
                file_hash="abc123",
                uploaded_after="2026-01-01T00:00:00+00:00",
            )

        assert result["match_id"] == "inv-existing"

    def test_returns_none_when_no_match(self, mock_db):
        with patch("src.tools.invoice_tools._repo") as mock_repo:
            mock_repo.find_recent_by_file_hash.return_value = None
            from src.tools.invoice_tools import find_recent_by_file_hash
            result = find_recent_by_file_hash(
                org_id="org-001",
                location_id="loc-001",
                file_hash="xyz789",
                uploaded_after="2026-01-01T00:00:00+00:00",
            )

        assert result["match_id"] is None


class TestUpdateTotalMismatchFlag:
    def test_sets_mismatch_flag(self, mock_db):
        with patch("src.tools.invoice_tools._repo") as mock_repo:
            from src.tools.invoice_tools import update_total_mismatch_flag
            result = update_total_mismatch_flag(invoice_id="inv-001", has_mismatch=True)

        assert result["status"] == "ok"
        mock_repo.update_has_total_mismatch.assert_called_once_with("inv-001", True)


class TestUpdateNonInvoiceFlag:
    def test_sets_non_invoice_flag(self, mock_db):
        with patch("src.tools.invoice_tools._repo") as mock_repo:
            from src.tools.invoice_tools import update_non_invoice_flag
            result = update_non_invoice_flag(invoice_id="inv-001", is_non_invoice=True)

        assert result["status"] == "ok"
        mock_repo.update_non_invoice_flag.assert_called_once_with("inv-001", True)


class TestGetDuplicateGroup:
    def test_returns_group_members(self, mock_db):
        fake_data = [
            {"id": "inv-1", "status": "approved"},
            {"id": "inv-2", "status": "suspected"},
        ]
        with patch("src.tools.invoice_tools._repo") as mock_repo:
            mock_repo.get_duplicate_group.return_value = fake_data
            from src.tools.invoice_tools import get_duplicate_group
            result = get_duplicate_group("group-abc")

        assert len(result) == 2
        assert result[0]["id"] == "inv-1"
