from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest
from src.domain.enums import InvoiceStatus, Source
from src.domain.exceptions import (
    InvoiceValidationError,
    PermanentError,
    ProviderError,
    RetryableError,
)
from src.domain.models import InvoiceRecord
from src.pipeline.orchestrator import InvoicePipeline


def _make_invoice(**overrides: object) -> InvoiceRecord:
    defaults = {
        "id": "inv-001",
        "org_id": "org-001",
        "status": InvoiceStatus.queued,
        "source": Source.web_upload,
        "original_filename": "test.pdf",
        "stored_path": "invoices/inv-001/test.pdf",
    }
    defaults.update(overrides)
    return InvoiceRecord(**defaults)  # type: ignore[arg-type]


def _make_step(
    stage_name: str = "test_step",
    progress_weight: int = 20,
    should_run: bool = True,
    side_effect: Exception | None = None,
) -> MagicMock:
    step = MagicMock()
    step.stage_name = stage_name
    step.progress_weight = progress_weight
    step.should_run = AsyncMock(return_value=should_run)
    if side_effect:
        step.execute = AsyncMock(side_effect=side_effect)
    else:
        step.execute = AsyncMock(return_value=_make_invoice())
    return step


def _make_repos(invoice: InvoiceRecord | None = None) -> tuple[MagicMock, MagicMock]:
    invoice_repo = MagicMock()
    invoice_repo.get_by_id.return_value = invoice or _make_invoice()

    job_repo = MagicMock()
    job_repo.count_failed_attempts.return_value = 0
    job_repo.release_stale_locks.return_value = 0
    job_repo.acquire_lock.return_value = "job-001"

    return invoice_repo, job_repo


class TestInvoicePipeline:
    @pytest.mark.asyncio
    async def test_successful_pipeline_run(self) -> None:
        invoice = _make_invoice()
        invoice_repo, job_repo = _make_repos(invoice)
        step = _make_step()

        pipeline = InvoicePipeline([step], invoice_repo, job_repo)
        await pipeline.process("inv-001", "org-001")

        invoice_repo.update_status.assert_any_call("inv-001", InvoiceStatus.processing)
        invoice_repo.update_status.assert_any_call("inv-001", InvoiceStatus.ready_for_review)
        job_repo.complete.assert_called_once_with("job-001")
        invoice_repo.set_processed_at.assert_called_once()

    @pytest.mark.asyncio
    async def test_skips_terminal_status(self) -> None:
        invoice = _make_invoice(status=InvoiceStatus.approved)
        invoice_repo, job_repo = _make_repos(invoice)
        step = _make_step()

        pipeline = InvoicePipeline([step], invoice_repo, job_repo)
        await pipeline.process("inv-001", "org-001")

        step.execute.assert_not_called()
        job_repo.acquire_lock.assert_not_called()

    @pytest.mark.asyncio
    async def test_skips_when_lock_not_acquired(self) -> None:
        invoice = _make_invoice()
        invoice_repo, job_repo = _make_repos(invoice)
        job_repo.acquire_lock.return_value = None
        step = _make_step()

        pipeline = InvoicePipeline([step], invoice_repo, job_repo)
        await pipeline.process("inv-001", "org-001")

        step.execute.assert_not_called()

    @pytest.mark.asyncio
    async def test_raises_permanent_error_for_missing_invoice(self) -> None:
        invoice_repo, job_repo = _make_repos()
        invoice_repo.get_by_id.return_value = None

        pipeline = InvoicePipeline([], invoice_repo, job_repo)

        with pytest.raises(PermanentError, match="not found"):
            await pipeline.process("inv-missing", "org-001")

    @pytest.mark.asyncio
    async def test_skips_already_done_step(self) -> None:
        invoice = _make_invoice()
        invoice_repo, job_repo = _make_repos(invoice)
        step = _make_step(should_run=False)

        pipeline = InvoicePipeline([step], invoice_repo, job_repo)
        await pipeline.process("inv-001", "org-001")

        step.execute.assert_not_called()
        job_repo.complete.assert_called_once()

    @pytest.mark.asyncio
    async def test_validation_error_sets_ready_for_review(self) -> None:
        invoice = _make_invoice()
        invoice_repo, job_repo = _make_repos(invoice)
        step = _make_step(side_effect=InvoiceValidationError("Missing fields"))

        pipeline = InvoicePipeline([step], invoice_repo, job_repo)
        await pipeline.process("inv-001", "org-001")

        invoice_repo.update_status.assert_any_call(
            "inv-001", InvoiceStatus.ready_for_review, error_message="Missing fields"
        )
        job_repo.complete.assert_called_once()

    @pytest.mark.asyncio
    async def test_retryable_error_sets_queued_and_reraises(self) -> None:
        invoice = _make_invoice()
        invoice_repo, job_repo = _make_repos(invoice)
        step = _make_step(side_effect=ProviderError("API timeout"))

        pipeline = InvoicePipeline([step], invoice_repo, job_repo)

        with pytest.raises(RetryableError):
            await pipeline.process("inv-001", "org-001")

        invoice_repo.update_status.assert_any_call(
            "inv-001", InvoiceStatus.queued, error_message="API timeout"
        )
        job_repo.fail.assert_called_once()

    @pytest.mark.asyncio
    async def test_unexpected_error_sets_failed(self) -> None:
        invoice = _make_invoice()
        invoice_repo, job_repo = _make_repos(invoice)
        step = _make_step(side_effect=RuntimeError("Unexpected crash"))

        pipeline = InvoicePipeline([step], invoice_repo, job_repo)
        await pipeline.process("inv-001", "org-001")

        invoice_repo.update_status.assert_any_call(
            "inv-001", InvoiceStatus.failed, error_message="Unexpected crash"
        )
        job_repo.fail.assert_called_once()

    @pytest.mark.asyncio
    async def test_unexpected_error_with_db_failure_raises_retryable(self) -> None:
        """When DB also fails during error recording, re-raise as RetryableError."""
        invoice = _make_invoice()
        invoice_repo, job_repo = _make_repos(invoice)
        step = _make_step(side_effect=RuntimeError("Unexpected crash"))

        # Make DB update_status fail on the second call (first call sets processing)
        call_count = 0

        def update_side_effect(*args: object, **kwargs: object) -> None:
            nonlocal call_count
            call_count += 1
            if call_count > 1:
                raise ConnectionError("DB is down")

        invoice_repo.update_status.side_effect = update_side_effect

        pipeline = InvoicePipeline([step], invoice_repo, job_repo)

        with pytest.raises(RetryableError, match="DB also failed"):
            await pipeline.process("inv-001", "org-001")


class TestPipelineResilience:
    """Tests for max attempts, stale locks, and per-step timeout."""

    @pytest.mark.asyncio
    async def test_max_attempts_exceeded_fails_permanently(self) -> None:
        """Invoice with too many past attempts → set failed, don't process."""
        invoice_repo, job_repo = _make_repos()
        job_repo.count_failed_attempts.return_value = 5  # equals max_attempts
        job_repo.get_last_error.return_value = "OCR provider timeout"

        pipeline = InvoicePipeline([], invoice_repo, job_repo, max_attempts=5)
        await pipeline.process("inv-001", "org-001")

        # Should set status to failed with last error detail
        invoice_repo.update_status.assert_called_once_with(
            "inv-001",
            InvoiceStatus.failed,
            error_message=(
                "Exceeded maximum processing attempts (5). "
                "Last error: OCR provider timeout"
            ),
        )
        # Should NOT acquire lock or process
        job_repo.acquire_lock.assert_not_called()

    @pytest.mark.asyncio
    async def test_below_max_attempts_processes_normally(self) -> None:
        """Invoice with attempts below max → processes normally."""
        invoice = _make_invoice()
        invoice_repo, job_repo = _make_repos(invoice)
        job_repo.count_failed_attempts.return_value = 4  # below max of 5
        step = _make_step()

        pipeline = InvoicePipeline([step], invoice_repo, job_repo, max_attempts=5)
        await pipeline.process("inv-001", "org-001")

        step.execute.assert_called_once()
        job_repo.complete.assert_called_once()

    @pytest.mark.asyncio
    async def test_stale_locks_released_before_acquire(self) -> None:
        """Orchestrator releases stale locks before attempting to acquire."""
        invoice = _make_invoice()
        invoice_repo, job_repo = _make_repos(invoice)
        step = _make_step()

        pipeline = InvoicePipeline(
            [step], invoice_repo, job_repo, stale_lock_minutes=10
        )
        await pipeline.process("inv-001", "org-001")

        # release_stale_locks should be called before acquire_lock
        job_repo.release_stale_locks.assert_called_once_with("inv-001", 10)
        job_repo.acquire_lock.assert_called_once()

    @pytest.mark.asyncio
    async def test_step_timeout_raises_retryable(self) -> None:
        """Step exceeding timeout → RetryableError."""
        import asyncio

        invoice = _make_invoice()
        invoice_repo, job_repo = _make_repos(invoice)

        # Create a step that takes too long
        async def slow_execute(inv: InvoiceRecord) -> InvoiceRecord:
            await asyncio.sleep(10)
            return inv

        step = _make_step()
        step.execute = slow_execute  # type: ignore[assignment]

        pipeline = InvoicePipeline(
            [step], invoice_repo, job_repo, step_timeout=0.05
        )

        with pytest.raises(RetryableError, match="timed out"):
            await pipeline.process("inv-001", "org-001")

        job_repo.fail.assert_called_once()
