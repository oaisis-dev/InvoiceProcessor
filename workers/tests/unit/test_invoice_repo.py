from __future__ import annotations

from datetime import UTC, datetime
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
        "file_hash": "abc123",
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
    def test_insert_includes_location_and_file_hash(self) -> None:
        db = _make_db_mock()
        repo = InvoiceRepository(db)

        repo.insert(
            invoice_id="inv-001",
            org_id="org-001",
            original_filename="invoice.pdf",
            stored_path="invoices/inv-001/invoice.pdf",
            source="email",
            location_id="loc-001",
            file_hash="deadbeef",
        )

        insert_payload = db.client.table.return_value.insert.call_args[0][0]
        assert insert_payload["location_id"] == "loc-001"
        assert insert_payload["file_hash"] == "deadbeef"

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

    def test_to_record_maps_uploaded_at(self) -> None:
        row = _sample_row()
        row["uploaded_at"] = "2025-01-15T10:30:00+00:00"
        row["processed_at"] = "2025-01-15T11:00:00+00:00"
        record = InvoiceRepository._to_record(row)
        assert record.uploaded_at == datetime(2025, 1, 15, 10, 30, tzinfo=UTC)
        assert record.processed_at == datetime(2025, 1, 15, 11, 0, tzinfo=UTC)

    def test_to_record_handles_none_uploaded_at(self) -> None:
        row = _sample_row()
        record = InvoiceRepository._to_record(row)
        assert record.uploaded_at is None
        assert record.processed_at is None

    def test_to_record_handles_missing_metadata(self) -> None:
        row = _sample_row()
        row["metadata"] = None
        record = InvoiceRepository._to_record(row)
        assert record.metadata == {}

    # ---- Duplicate detection ---------------------------------------------------

    def test_to_record_maps_duplicate_fields(self) -> None:
        row = _sample_row()
        row["duplicate_status"] = "suspected"
        row["duplicate_of"] = "inv-original"
        row["duplicate_group_id"] = "group-abc"
        record = InvoiceRepository._to_record(row)
        assert record.duplicate_status == "suspected"
        assert record.duplicate_of == "inv-original"
        assert record.duplicate_group_id == "group-abc"

    def test_to_record_defaults_duplicate_status_to_unchecked(self) -> None:
        row = _sample_row()
        # No duplicate columns in row (pre-migration data)
        record = InvoiceRepository._to_record(row)
        assert record.duplicate_status == "unchecked"
        assert record.duplicate_of is None
        assert record.duplicate_group_id is None

    def test_find_recent_by_file_hash_returns_latest_match(self) -> None:
        db = _make_db_mock()
        query = (
            db.client.table.return_value.select.return_value.eq.return_value
            .eq.return_value.eq.return_value.gte.return_value.order.return_value
            .limit.return_value
        )
        query.execute.return_value.data = [{"id": "inv-existing"}]

        repo = InvoiceRepository(db)
        match = repo.find_recent_by_file_hash(
            org_id="org-1",
            location_id="loc-1",
            file_hash="abc",
            uploaded_after="2026-01-01T00:00:00+00:00",
        )

        assert match == "inv-existing"

    def test_find_duplicates_calls_supabase(self) -> None:
        db = _make_db_mock()
        chain = db.client.table.return_value.select.return_value
        eq = chain.eq.return_value
        match_chain = eq.ilike.return_value.ilike.return_value.neq.return_value.neq.return_value
        match_chain.execute.return_value.data = []

        repo = InvoiceRepository(db)
        result = repo.find_duplicates("org-1", "Sysco", "INV-123", "inv-self")

        assert result == []
        db.client.table.assert_called_with("invoices")

    def test_find_duplicates_escapes_like_chars(self) -> None:
        db = _make_db_mock()
        chain = db.client.table.return_value.select.return_value
        eq = chain.eq.return_value
        match_chain = eq.ilike.return_value.ilike.return_value.neq.return_value.neq.return_value
        match_chain.execute.return_value.data = []

        repo = InvoiceRepository(db)
        repo.find_duplicates("org-1", "100% Vendor", "INV_001", "inv-self")

        # Verify ilike was called with escaped values
        ilike_calls = chain.eq.return_value.ilike.call_args_list
        assert ilike_calls[0] == (("vendor_name", r"100\% Vendor"),)

    def test_update_duplicate_status_updates_columns(self) -> None:
        db = _make_db_mock()
        repo = InvoiceRepository(db)
        repo.update_duplicate_status(
            "inv-001",
            status="suspected",
            duplicate_of="inv-original",
            duplicate_group_id="group-abc",
        )

        call_data = db.client.table.return_value.update.call_args[0][0]
        assert call_data["duplicate_status"] == "suspected"
        assert call_data["duplicate_of"] == "inv-original"
        assert call_data["duplicate_group_id"] == "group-abc"

    def test_update_duplicate_status_skips_none_values(self) -> None:
        db = _make_db_mock()
        repo = InvoiceRepository(db)
        repo.update_duplicate_status("inv-001", status="none")

        call_data = db.client.table.return_value.update.call_args[0][0]
        assert call_data == {"duplicate_status": "none"}

    def test_update_duplicate_status_noop_when_all_none(self) -> None:
        db = _make_db_mock()
        repo = InvoiceRepository(db)
        repo.update_duplicate_status("inv-001")

        db.client.table.return_value.update.assert_not_called()

    def test_get_duplicate_group(self) -> None:
        db = _make_db_mock()
        fake_data = [
            {"id": "inv-1", "status": "approved"},
            {"id": "inv-2", "status": "suspected"},
        ]
        chain = db.client.table.return_value.select.return_value
        chain.eq.return_value.order.return_value.execute.return_value.data = fake_data

        repo = InvoiceRepository(db)
        result = repo.get_duplicate_group("group-abc")

        assert len(result) == 2
        assert result[0]["id"] == "inv-1"

    def test_advisory_lock_calls_rpc(self) -> None:
        db = _make_db_mock()
        repo = InvoiceRepository(db)
        repo.advisory_lock(12345)

        db.client.rpc.assert_called_once_with(
            "advisory_lock_invoice_dedup", {"lock_key": 12345}
        )

    def test_advisory_unlock_calls_rpc(self) -> None:
        db = _make_db_mock()
        repo = InvoiceRepository(db)
        repo.advisory_unlock(12345)

        db.client.rpc.assert_called_once_with(
            "advisory_unlock_invoice_dedup", {"lock_key": 12345}
        )
