"""InvoicePipeline — runs steps, handles idempotency, crash recovery."""

from __future__ import annotations

import asyncio
from typing import Any

from src.domain.enums import InvoiceStatus
from src.domain.exceptions import (
    InvoiceValidationError,
    PermanentError,
    RetryableError,
)
from src.pipeline.progress import ProgressTracker
from src.repositories.invoice_repo import InvoiceRepository
from src.repositories.processing_job_repo import ProcessingJobRepository
from src.utils.logging import get_logger

logger = get_logger(__name__)

TERMINAL_STATUSES = {
    InvoiceStatus.ready_for_review,
    InvoiceStatus.approved,
    InvoiceStatus.exported,
}


class InvoicePipeline:
    """Orchestrates the invoice processing pipeline."""

    def __init__(
        self,
        steps: list[Any],  # list[PipelineStep] — using Any to avoid Protocol covariance issues
        invoice_repo: InvoiceRepository,
        job_repo: ProcessingJobRepository,
        max_attempts: int = 5,
        step_timeout: float = 300.0,
        stale_lock_minutes: int = 15,
    ) -> None:
        self._steps = steps
        self._invoice_repo = invoice_repo
        self._job_repo = job_repo
        self._max_attempts = max_attempts
        self._step_timeout = step_timeout
        self._stale_lock_minutes = stale_lock_minutes

    async def process(
        self, invoice_id: str, org_id: str, attempt: int = 1
    ) -> None:
        """Process a single invoice through the full pipeline."""

        # 1. Max attempt enforcement (count only real failures, not Pub/Sub payload)
        past_attempts = self._job_repo.count_failed_attempts(invoice_id)
        if past_attempts >= self._max_attempts:
            last_error = self._job_repo.get_last_error(invoice_id)
            logger.error(
                "Invoice %s exceeded max attempts (%d/%d), failing permanently. "
                "Last error: %s",
                invoice_id,
                past_attempts,
                self._max_attempts,
                last_error or "unknown",
            )
            error_msg = (
                f"Exceeded maximum processing attempts ({self._max_attempts}). "
                f"Last error: {last_error or 'unknown'}"
            )
            self._invoice_repo.update_status(
                invoice_id,
                InvoiceStatus.failed,
                error_message=error_msg,
            )
            return

        # 2. Load invoice from DB
        invoice = self._invoice_repo.get_by_id(invoice_id)
        if invoice is None:
            logger.error("Invoice %s not found", invoice_id)
            raise PermanentError(f"Invoice {invoice_id} not found")

        # 3. Guard: skip if already in terminal state
        if invoice.status in TERMINAL_STATUSES:
            logger.info(
                "Invoice %s already in terminal state '%s', skipping",
                invoice_id,
                invoice.status,
            )
            return

        # 4. Release stale locks from crashed workers
        self._job_repo.release_stale_locks(invoice_id, self._stale_lock_minutes)

        # 5. Acquire processing lock
        job_id = self._job_repo.acquire_lock(invoice_id, attempt)
        if job_id is None:
            logger.warning("Invoice %s is already being processed, skipping", invoice_id)
            return

        # 6. Set status to processing
        self._invoice_repo.update_status(invoice_id, InvoiceStatus.processing)

        progress = ProgressTracker(self._invoice_repo)

        try:
            # 7. Run each step
            for step in self._steps:
                should_run = await step.should_run(invoice)
                if not should_run:
                    logger.info(
                        "Skipping step '%s' for invoice %s (already done)",
                        step.stage_name,
                        invoice_id,
                    )
                    progress.advance(invoice_id, step.progress_weight)
                    continue

                # Write processing stage to DB (crash-safety breadcrumb)
                self._invoice_repo.update_processing_stage(invoice_id, step.stage_name)
                self._job_repo.update_stage(job_id, step.stage_name)

                logger.info("Running step '%s' for invoice %s", step.stage_name, invoice_id)

                # Per-step timeout
                try:
                    invoice = await asyncio.wait_for(
                        step.execute(invoice),
                        timeout=self._step_timeout,
                    )
                except TimeoutError:
                    raise RetryableError(
                        f"Step '{step.stage_name}' timed out after {self._step_timeout}s"
                    )

                progress.advance(invoice_id, step.progress_weight)

            # 8. On completion
            self._invoice_repo.update_status(invoice_id, InvoiceStatus.ready_for_review)
            self._invoice_repo.set_processed_at(invoice_id)
            self._job_repo.complete(job_id)
            progress.complete(invoice_id)
            logger.info("Invoice %s processing completed successfully", invoice_id)

        except InvoiceValidationError as exc:
            # 9. Validation error — set ready_for_review with error message
            logger.warning("Validation error for invoice %s: %s", invoice_id, exc)
            self._invoice_repo.update_status(
                invoice_id,
                InvoiceStatus.ready_for_review,
                error_message=str(exc),
            )
            self._invoice_repo.set_processed_at(invoice_id)
            self._job_repo.complete(job_id)
            progress.complete(invoice_id)

        except RetryableError as exc:
            # 10. Transient error — set status to queued, re-raise for Pub/Sub retry
            logger.error("Retryable error for invoice %s: %s", invoice_id, exc)
            self._invoice_repo.update_status(
                invoice_id, InvoiceStatus.queued, error_message=str(exc)
            )
            self._job_repo.fail(job_id, str(exc))
            raise

        except Exception as exc:
            # 11. Unexpected error — try to record failure, but if DB is also
            # down, re-raise as RetryableError so Pub/Sub retries.
            logger.error("Unexpected error for invoice %s: %s", invoice_id, exc)
            try:
                self._invoice_repo.update_status(
                    invoice_id, InvoiceStatus.failed, error_message=str(exc)
                )
                self._job_repo.fail(job_id, str(exc))
            except Exception as db_exc:
                logger.error(
                    "Failed to record error for invoice %s: %s",
                    invoice_id,
                    db_exc,
                )
                raise RetryableError(
                    f"Original: {exc}; DB also failed: {db_exc}"
                ) from exc
