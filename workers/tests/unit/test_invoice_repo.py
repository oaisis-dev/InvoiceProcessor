from __future__ import annotations

from unittest.mock import MagicMock

from src.domain.enums import InvoiceStatus
from src.repositories.invoice_repo import InvoiceRepository


def _make_db_mock() -> MagicMock:
    db = MagicMock()
    db.client = MagicMock()
    return db


def _sample_row() -> dict:
    return {
        "id": "inv-001",
        "org_id": "org-001",
        "status": "queued",
        "source": "web_upload",
        "original_filename": "test.pdf",
        "stored_path": "invoices/inv-001/test.pdf",
        "location_id": None,
        "processing_stage": None,
        "vendor_name": "Sysco",
        "invoice_number": "INV-123",
        "invoice_date": "2025-01-15",
        "total_amount": "1234.56",
        "metadata": {"key": "value"},
        "raw_text": "some text",
        "confidence_scores": {"ocr": 0.95},
        "error_message": None,
        "progress": 0,
    }


class TestInvoiceRepository:
    def test_get_by_id_found(self) -> None:
        db = _make_db_mock()
        row = _sample_row()
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.maybe_single.return_value.execute.return_value.data = row

        repo = InvoiceRepository(db)
        record = repo.get_by_id("inv-001")

        assert record is not None
        assert record.id == "inv-001"
        assert record.vendor_name == "Sysco"
        assert record.total_amount == 1234.56

    def test_get_by_id_not_found(self) -> None:
        db = _make_db_mock()
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.maybe_single.return_value.execute.return_value.data = None

        repo = InvoiceRepository(db)
        record = repo.get_by_id("nonexistent")

        assert record is None

    def test_update_status(self) -> None:
        db = _make_db_mock()
        repo = InvoiceRepository(db)
        repo.update_status("inv-001", InvoiceStatus.processing)

        db.client.table.assert_called_with("invoices")
        db.client.table.return_value.update.assert_called_once()
        call_data = db.client.table.return_value.update.call_args[0][0]
        assert call_data["status"] == InvoiceStatus.processing

    def test_update_status_with_error(self) -> None:
        db = _make_db_mock()
        repo = InvoiceRepository(db)
        repo.update_status("inv-001", InvoiceStatus.failed, error_message="OCR timeout")

        call_data = db.client.table.return_value.update.call_args[0][0]
        assert call_data["status"] == InvoiceStatus.failed
        assert call_data["error_message"] == "OCR timeout"

    def test_update_progress(self) -> None:
        db = _make_db_mock()
        repo = InvoiceRepository(db)
        repo.update_progress("inv-001", 50)

        call_data = db.client.table.return_value.update.call_args[0][0]
        assert call_data["progress"] == 50

    def test_store_raw_text(self) -> None:
        db = _make_db_mock()
        repo = InvoiceRepository(db)
        repo.store_raw_text("inv-001", "extracted text", 0.92)

        call_data = db.client.table.return_value.update.call_args[0][0]
        assert call_data["raw_text"] == "extracted text"
        assert call_data["confidence_scores"] == {"ocr": 0.92}

    def test_to_record_handles_none_total(self) -> None:
        row = _sample_row()
        row["total_amount"] = None
        record = InvoiceRepository._to_record(row)
        assert record.total_amount is None

    def test_to_record_handles_missing_metadata(self) -> None:
        row = _sample_row()
        row["metadata"] = None
        record = InvoiceRepository._to_record(row)
        assert record.metadata == {}
