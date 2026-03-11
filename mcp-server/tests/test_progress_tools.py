"""Tests for progress_tools MCP wrappers."""

from __future__ import annotations

from unittest.mock import patch

import pytest


class TestUpdateProgress:
    def test_updates_stage_and_progress(self, mock_db):
        with patch("src.tools.progress_tools._repo") as mock_repo:
            from src.tools.progress_tools import update_progress
            result = update_progress(
                invoice_id="inv-001", stage="extraction", progress=40
            )

        assert result["status"] == "ok"
        assert result["stage"] == "extraction"
        assert result["progress"] == "40"
        mock_repo.update_processing_stage.assert_called_once_with("inv-001", "extraction")
        mock_repo.update_progress.assert_called_once_with("inv-001", 40)


class TestUpdateInvoiceStatus:
    def test_updates_status(self, mock_db):
        with patch("src.tools.progress_tools._repo") as mock_repo:
            from src.tools.progress_tools import update_invoice_status
            result = update_invoice_status(invoice_id="inv-001", status="processing")

        assert result["status"] == "ok"
        assert result["new_status"] == "processing"
        mock_repo.update_status.assert_called_once_with(
            "inv-001", "processing", error_message=None
        )

    def test_updates_status_with_error_message(self, mock_db):
        with patch("src.tools.progress_tools._repo") as mock_repo:
            from src.tools.progress_tools import update_invoice_status
            result = update_invoice_status(
                invoice_id="inv-001", status="failed", error_message="OCR timeout"
            )

        assert result["new_status"] == "failed"
        mock_repo.update_status.assert_called_once_with(
            "inv-001", "failed", error_message="OCR timeout"
        )


class TestUpdateInvoiceMetadata:
    def test_merges_metadata(self, mock_db):
        with patch("src.tools.progress_tools._repo") as mock_repo:
            from src.tools.progress_tools import update_invoice_metadata
            result = update_invoice_metadata(
                invoice_id="inv-001", updates={"key": "value", "count": 42}
            )

        assert result["status"] == "ok"
        mock_repo.update_metadata.assert_called_once_with(
            "inv-001", {"key": "value", "count": 42}
        )


class TestStoreRawText:
    def test_stores_text_and_confidence(self, mock_db):
        with patch("src.tools.progress_tools._repo") as mock_repo:
            from src.tools.progress_tools import store_raw_text
            result = store_raw_text(
                invoice_id="inv-001", raw_text="OCR output here", confidence=0.92
            )

        assert result["status"] == "ok"
        mock_repo.store_raw_text.assert_called_once_with("inv-001", "OCR output here", 0.92)
