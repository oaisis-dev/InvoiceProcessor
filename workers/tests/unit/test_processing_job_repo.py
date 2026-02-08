from __future__ import annotations

from unittest.mock import MagicMock

from src.repositories.processing_job_repo import ProcessingJobRepository


def _make_db_mock() -> MagicMock:
    db = MagicMock()
    db.client = MagicMock()
    return db


class TestProcessingJobRepository:
    def test_acquire_lock_success(self) -> None:
        db = _make_db_mock()
        db.client.rpc.return_value.execute.return_value.data = "job-001"

        repo = ProcessingJobRepository(db)
        job_id = repo.acquire_lock("inv-001", attempt=1)

        assert job_id == "job-001"
        db.client.rpc.assert_called_once_with(
            "acquire_processing_lock",
            {"p_invoice_id": "inv-001", "p_attempt": 1},
        )

    def test_acquire_lock_already_running(self) -> None:
        db = _make_db_mock()
        db.client.rpc.return_value.execute.return_value.data = None

        repo = ProcessingJobRepository(db)
        job_id = repo.acquire_lock("inv-001")

        assert job_id is None

    def test_update_stage(self) -> None:
        db = _make_db_mock()
        repo = ProcessingJobRepository(db)
        repo.update_stage("job-001", "ocr")

        call_data = db.client.table.return_value.update.call_args[0][0]
        assert call_data["stage"] == "ocr"

    def test_complete(self) -> None:
        db = _make_db_mock()
        repo = ProcessingJobRepository(db)
        repo.complete("job-001")

        call_data = db.client.table.return_value.update.call_args[0][0]
        assert call_data["status"] == "completed"
        assert "completed_at" in call_data

    def test_fail(self) -> None:
        db = _make_db_mock()
        repo = ProcessingJobRepository(db)
        repo.fail("job-001", "OCR provider timeout")

        call_data = db.client.table.return_value.update.call_args[0][0]
        assert call_data["status"] == "failed"
        assert call_data["error_message"] == "OCR provider timeout"
        assert "completed_at" in call_data
