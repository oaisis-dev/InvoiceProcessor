"""InvoicePipeline — runs steps, handles idempotency, crash recovery."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from src.domain.enums import InvoiceStatus
from src.domain.exceptions import (
    InvoiceValidationError,
    PermanentError,
    RetryableError,
)
from src.domain.models import InvoiceRecord
from src.pipeline.progress import ProgressTracker
from src.pipeline.steps.base import PipelineStep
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
    ) -> None:
        self._steps = steps
        self._invoice_repo = invoice_repo
        self._job_repo = job_repo

    async def process(
        self, invoice_id: str, org_id: str, attempt: int = 1
    ) -> None:
        """Process a single invoice through the full pipeline."""

        # 1. Load invoice from DB
        invoice = self._invoice_repo.get_by_id(invoice_id)
        if invoice is None:
            logger.error("Invoice %s not found", invoice_id)
            raise PermanentError(f"Invoice {invoice_id} not found")

        # 2. Guard: skip if already in terminal state
        if invoice.status in TERMINAL_STATUSES:
            logger.info(
                "Invoice %s already in terminal state '%s', skipping",
                invoice_id,
                invoice.status,
            )
            return

        # 3. Acquire processing lock
        job_id = self._job_repo.acquire_lock(invoice_id, attempt)
        if job_id is None:
            logger.warning("Invoice %s is already being processed, skipping", invoice_id)
            return

        # 4. Set status to processing
        self._invoice_repo.update_status(invoice_id, InvoiceStatus.processing)

        progress = ProgressTracker(self._invoice_repo)

        try:
            # 5. Run each step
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
                invoice = await step.execute(invoice)
                progress.advance(invoice_id, step.progress_weight)

            # 6. On completion
            self._invoice_repo.update_status(invoice_id, InvoiceStatus.ready_for_review)
            self._invoice_repo.set_processed_at(invoice_id)
            self._job_repo.complete(job_id)
            progress.complete(invoice_id)
            logger.info("Invoice %s processing completed successfully", invoice_id)

        except InvoiceValidationError as exc:
            # 7. Validation error — set ready_for_review with error message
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
            # 8. Transient error — set status to queued, re-raise for Pub/Sub retry
            logger.error("Retryable error for invoice %s: %s", invoice_id, exc)
            self._invoice_repo.update_status(
                invoice_id, InvoiceStatus.queued, error_message=str(exc)
            )
            self._job_repo.fail(job_id, str(exc))
            raise

        except Exception as exc:
            # 9. Unexpected error — try to record failure, but if DB is also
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
