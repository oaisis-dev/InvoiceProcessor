"""Tests for duplicate_tools MCP wrappers."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, UTC
from unittest.mock import patch

import pytest


@dataclass
class FakeRecord:
    id: str = "inv-dup"
    org_id: str = "org-001"
    status: str = "queued"
    source: str = "web_upload"
    original_filename: str = "dup.pdf"
    stored_path: str = "invoices/inv-dup/dup.pdf"
    file_hash: str = "def456"
    location_id: str | None = None
    processing_stage: str | None = None
    vendor_name: str = "Sysco"
    invoice_number: str = "INV-123"
    invoice_date: str = "2025-01-15"
    total_amount: float = 500.00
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


class TestFindDuplicates:
    def test_returns_serialized_records(self, mock_db):
        records = [FakeRecord(id="inv-dup-1"), FakeRecord(id="inv-dup-2")]
        with patch("src.tools.duplicate_tools._repo") as mock_repo:
            mock_repo.find_duplicates.return_value = records
            from src.tools.duplicate_tools import find_duplicates
            result = find_duplicates(
                org_id="org-001",
                vendor_name="Sysco",
                invoice_number="INV-123",
                exclude_id="inv-self",
            )

        assert len(result) == 2
        assert result[0]["id"] == "inv-dup-1"
        assert "pdf_bytes" not in result[0]
        assert "page_texts" not in result[0]
        mock_repo.find_duplicates.assert_called_once_with(
            "org-001", "Sysco", "INV-123", "inv-self"
        )

    def test_returns_empty_list_when_no_duplicates(self, mock_db):
        with patch("src.tools.duplicate_tools._repo") as mock_repo:
            mock_repo.find_duplicates.return_value = []
            from src.tools.duplicate_tools import find_duplicates
            result = find_duplicates(
                org_id="org-001",
                vendor_name="Sysco",
                invoice_number="INV-999",
                exclude_id="inv-self",
            )

        assert result == []

    def test_converts_datetimes_to_iso(self, mock_db):
        record = FakeRecord(
            id="inv-dup",
            uploaded_at=datetime(2025, 3, 1, 12, 0, tzinfo=UTC),
        )
        with patch("src.tools.duplicate_tools._repo") as mock_repo:
            mock_repo.find_duplicates.return_value = [record]
            from src.tools.duplicate_tools import find_duplicates
            result = find_duplicates(
                org_id="org-001",
                vendor_name="Sysco",
                invoice_number="INV-123",
                exclude_id="inv-self",
            )

        assert "2025-03-01" in result[0]["uploaded_at"]


class TestUpdateDuplicateStatus:
    def test_updates_status(self, mock_db):
        with patch("src.tools.duplicate_tools._repo") as mock_repo:
            from src.tools.duplicate_tools import update_duplicate_status
            result = update_duplicate_status(
                invoice_id="inv-001",
                duplicate_status="suspected",
                duplicate_of="inv-original",
                duplicate_group_id="group-abc",
            )

        assert result["status"] == "ok"
        mock_repo.update_duplicate_status.assert_called_once_with(
            "inv-001",
            status="suspected",
            duplicate_of="inv-original",
            duplicate_group_id="group-abc",
        )

    def test_updates_status_only(self, mock_db):
        with patch("src.tools.duplicate_tools._repo") as mock_repo:
            from src.tools.duplicate_tools import update_duplicate_status
            result = update_duplicate_status(
                invoice_id="inv-001", duplicate_status="none"
            )

        assert result["status"] == "ok"
        mock_repo.update_duplicate_status.assert_called_once_with(
            "inv-001",
            status="none",
            duplicate_of=None,
            duplicate_group_id=None,
        )


class TestAdvisoryLock:
    def test_acquires_lock(self, mock_db):
        with patch("src.tools.duplicate_tools._repo") as mock_repo:
            from src.tools.duplicate_tools import advisory_lock
            result = advisory_lock(key=12345)

        assert result["status"] == "locked"
        assert result["key"] == "12345"
        mock_repo.advisory_lock.assert_called_once_with(12345)


class TestAdvisoryUnlock:
    def test_releases_lock(self, mock_db):
        with patch("src.tools.duplicate_tools._repo") as mock_repo:
            from src.tools.duplicate_tools import advisory_unlock
            result = advisory_unlock(key=12345)

        assert result["status"] == "unlocked"
        assert result["key"] == "12345"
        mock_repo.advisory_unlock.assert_called_once_with(12345)
