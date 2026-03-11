"""Tests for job_tools MCP wrappers."""

from __future__ import annotations

from unittest.mock import patch

import pytest


class TestAcquireJobLock:
    def test_returns_job_id_when_acquired(self, mock_db):
        with patch("src.tools.job_tools._repo") as mock_repo:
            mock_repo.acquire_lock.return_value = "job-001"
            from src.tools.job_tools import acquire_job_lock
            result = acquire_job_lock(invoice_id="inv-001", attempt=1)

        assert result["job_id"] == "job-001"
        assert result["invoice_id"] == "inv-001"
        mock_repo.acquire_lock.assert_called_once_with("inv-001", 1)

    def test_returns_none_when_already_locked(self, mock_db):
        with patch("src.tools.job_tools._repo") as mock_repo:
            mock_repo.acquire_lock.return_value = None
            from src.tools.job_tools import acquire_job_lock
            result = acquire_job_lock(invoice_id="inv-001")

        assert result["job_id"] is None


class TestUpdateJobStage:
    def test_updates_stage(self, mock_db):
        with patch("src.tools.job_tools._repo") as mock_repo:
            from src.tools.job_tools import update_job_stage
            result = update_job_stage(job_id="job-001", stage="extraction")

        assert result["status"] == "ok"
        assert result["stage"] == "extraction"
        mock_repo.update_stage.assert_called_once_with("job-001", "extraction")


class TestCompleteJob:
    def test_completes_job(self, mock_db):
        with patch("src.tools.job_tools._repo") as mock_repo:
            from src.tools.job_tools import complete_job
            result = complete_job(job_id="job-001")

        assert result["status"] == "ok"
        mock_repo.complete.assert_called_once_with("job-001")


class TestFailJob:
    def test_fails_job_with_error(self, mock_db):
        with patch("src.tools.job_tools._repo") as mock_repo:
            from src.tools.job_tools import fail_job
            result = fail_job(job_id="job-001", error_message="OCR timeout")

        assert result["status"] == "ok"
        mock_repo.fail.assert_called_once_with("job-001", "OCR timeout")


class TestReleaseStaleLocks:
    def test_releases_stale_locks(self, mock_db):
        with patch("src.tools.job_tools._repo") as mock_repo:
            mock_repo.release_stale_locks.return_value = 2
            from src.tools.job_tools import release_stale_locks
            result = release_stale_locks(invoice_id="inv-001", stale_minutes=30)

        assert result["released_count"] == 2
        mock_repo.release_stale_locks.assert_called_once_with("inv-001", 30)

    def test_returns_zero_when_no_stale(self, mock_db):
        with patch("src.tools.job_tools._repo") as mock_repo:
            mock_repo.release_stale_locks.return_value = 0
            from src.tools.job_tools import release_stale_locks
            result = release_stale_locks(invoice_id="inv-001")

        assert result["released_count"] == 0
        # Default stale_minutes=15
        mock_repo.release_stale_locks.assert_called_once_with("inv-001", 15)
