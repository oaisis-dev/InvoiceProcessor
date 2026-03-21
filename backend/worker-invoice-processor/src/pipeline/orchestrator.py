"""InvoicePipeline — runs steps, handles idempotency, crash recovery."""

from __future__ import annotations

import asyncio
from typing import Any

from notifications.publisher import NoOpNotificationPublisher, NotificationPublisherPort
from notifications.repositories.activity_event_repo import ActivityEventRepository
from notifications.types import (
    ActivityEventInput,
    ActivityEventType,
    NotificationCategory,
    NotificationPolicy,
    NotificationSeverity,
)
from shared.enums import InvoiceStatus
from shared.repositories.invoice_repo import InvoiceRepository
from shared.repositories.processing_job_repo import ProcessingJobRepository

from src.domain.exceptions import (
    InvoiceValidationError,
    PermanentError,
    RetryableError,
)
from src.pipeline.progress import ProgressTracker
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
        step_timeout: float = 300.0,
        stale_lock_minutes: int = 15,
        activity_event_repo: ActivityEventRepository | None = None,
        notification_publisher: NotificationPublisherPort | None = None,
    ) -> None:
        self._steps = steps
        self._invoice_repo = invoice_repo
        self._job_repo = job_repo
        self._step_timeout = step_timeout
        self._stale_lock_minutes = stale_lock_minutes
        self._activity_event_repo = activity_event_repo
        self._notification_publisher: NotificationPublisherPort = (
            notification_publisher or NoOpNotificationPublisher()
        )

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

        # 3. Release stale locks from crashed workers
        self._job_repo.release_stale_locks(invoice_id, self._stale_lock_minutes)

        # 4. Acquire processing lock
        job_id = self._job_repo.acquire_lock(invoice_id, attempt)
        if job_id is None:
            logger.warning("Invoice %s is already being processed, skipping", invoice_id)
            return

        # 5. Set status to processing
        self._invoice_repo.update_status(invoice_id, InvoiceStatus.processing)

        progress = ProgressTracker(self._invoice_repo)

        try:
            # 6. Run each step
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

            # 7. On completion
            self._invoice_repo.update_status(invoice_id, InvoiceStatus.ready_for_review)
            self._invoice_repo.set_processed_at(invoice_id)
            self._job_repo.complete(job_id)
            progress.complete(invoice_id)
            logger.info("Invoice %s processing completed successfully", invoice_id)
            await self._emit_activity_event(
                org_id,
                ActivityEventType.invoice_ready_for_review,
                NotificationSeverity.info,
                NotificationPolicy.uploader_or_managers,
                invoice_id,
                {
                    "vendor_name": getattr(invoice, "vendor_name", "") or "",
                    "total": str(getattr(invoice, "total_amount", "") or ""),
                },
            )

        except InvoiceValidationError as exc:
            # 8. Validation error — set ready_for_review with error message
            logger.warning("Validation error for invoice %s: %s", invoice_id, exc)
            self._invoice_repo.update_status(
                invoice_id,
                InvoiceStatus.ready_for_review,
                error_message=str(exc),
            )
            self._invoice_repo.set_processed_at(invoice_id)
            self._job_repo.complete(job_id)
            progress.complete(invoice_id)
            await self._emit_activity_event(
                org_id,
                ActivityEventType.invoice_needs_attention,
                NotificationSeverity.warning,
                NotificationPolicy.uploader_or_managers,
                invoice_id,
                {
                    "vendor_name": getattr(invoice, "vendor_name", "") or "",
                    "error_summary": str(exc)[:200],
                },
            )

        except RetryableError as exc:
            # 9. Transient error — set status to queued, re-raise for Pub/Sub retry
            logger.error("Retryable error for invoice %s: %s", invoice_id, exc)
            self._invoice_repo.update_status(
                invoice_id, InvoiceStatus.queued, error_message=str(exc)
            )
            self._job_repo.fail(job_id, str(exc))
            raise

        except Exception as exc:
            # 10. Unexpected error — try to record failure, but if DB is also
            # down, re-raise as RetryableError so Pub/Sub retries.
            logger.error("Unexpected error for invoice %s: %s", invoice_id, exc)
            try:
                self._invoice_repo.update_status(
                    invoice_id, InvoiceStatus.failed, error_message=str(exc)
                )
                self._job_repo.fail(job_id, str(exc))
                await self._emit_activity_event(
                    org_id,
                    ActivityEventType.invoice_processing_failed,
                    NotificationSeverity.critical,
                    NotificationPolicy.uploader_or_managers,
                    invoice_id,
                    {
                        "error_summary": str(exc)[:200],
                        "invoice_id": invoice_id,
                    },
                )
            except Exception as db_exc:
                logger.error(
                    "Failed to record error for invoice %s: %s",
                    invoice_id,
                    db_exc,
                )
                raise RetryableError(
                    f"Original: {exc}; DB also failed: {db_exc}"
                ) from exc

    async def _emit_activity_event(
        self,
        org_id: str,
        event_type: ActivityEventType,
        severity: NotificationSeverity,
        policy: NotificationPolicy,
        invoice_id: str,
        payload: dict[str, Any],
    ) -> None:
        """Fire-and-forget activity event creation + Pub/Sub publish."""
        if self._activity_event_repo is None:
            return
        try:
            event = ActivityEventInput(
                org_id=org_id,
                actor_user_id=None,
                event_type=event_type,
                category=NotificationCategory.invoice,
                severity=severity,
                resource_type="invoice",
                resource_id=invoice_id,
                notification_policy=policy,
                payload=payload,
            )
            event_id = self._activity_event_repo.append(
                org_id=event.org_id,
                actor_user_id=event.actor_user_id,
                event_type=event.event_type,
                category=event.category,
                severity=event.severity,
                resource_type=event.resource_type,
                resource_id=event.resource_id,
                notification_policy=event.notification_policy,
                payload=event.payload,
            )
            if event_id:
                logger.info("Activity event created: %s (%s)", event_id, event_type)
                try:
                    await self._notification_publisher.publish(event_id)
                except Exception:
                    logger.debug("Publish failed for %s — reconciler will handle", event_id)
        except Exception as exc:
            logger.error("Failed to emit activity event for %s: %s", invoice_id, exc)
