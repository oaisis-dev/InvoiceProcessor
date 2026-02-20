from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from src.domain.models import ProcessingJob
from src.repositories.base import SupabaseClientManager
from src.utils.logging import get_logger

logger = get_logger(__name__)

TABLE = "processing_jobs"


class ProcessingJobRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def acquire_lock(self, invoice_id: str, attempt: int = 1) -> str | None:
        """Atomic lock via RPC. Returns job_id if acquired, None if already running."""
        result = self._db.client.rpc(
            "acquire_processing_lock",
            {"p_invoice_id": invoice_id, "p_attempt": attempt},
        ).execute()
        job_id: str | None = result.data  # type: ignore[assignment]
        if job_id:
            logger.info("Acquired lock for invoice %s (job %s)", invoice_id, job_id)
        else:
            logger.warning("Lock not acquired for invoice %s — already running", invoice_id)
        return job_id

    def update_stage(self, job_id: str, stage: str) -> None:
        self._db.client.table(TABLE).update(
            {"stage": stage}
        ).eq("id", job_id).execute()

    def complete(self, job_id: str) -> None:
        self._db.client.table(TABLE).update(
            {
                "status": "completed",
                "completed_at": datetime.now(UTC).isoformat(),
            }
        ).eq("id", job_id).execute()
        logger.info("Job %s completed", job_id)

    def fail(self, job_id: str, error_message: str) -> None:
        self._db.client.table(TABLE).update(
            {
                "status": "failed",
                "error_message": error_message,
                "completed_at": datetime.now(UTC).isoformat(),
            }
        ).eq("id", job_id).execute()
        logger.info("Job %s failed: %s", job_id, error_message)

    def release_stale_locks(self, invoice_id: str, stale_minutes: int = 15) -> int:
        """Mark 'running' jobs as 'failed' if started more than stale_minutes ago.

        Called by the orchestrator before acquiring a lock. Returns count released.
        """
        cutoff = (datetime.now(UTC) - timedelta(minutes=stale_minutes)).isoformat()
        result = (
            self._db.client.table(TABLE)
            .update({
                "status": "failed",
                "error_message": f"Stale lock released (running > {stale_minutes}min)",
                "completed_at": datetime.now(UTC).isoformat(),
            })
            .eq("invoice_id", invoice_id)
            .eq("status", "running")
            .lt("started_at", cutoff)
            .execute()
        )
        count = len(result.data) if result.data else 0
        if count > 0:
            logger.warning(
                "Released %d stale lock(s) for invoice %s (older than %dmin)",
                count,
                invoice_id,
                stale_minutes,
            )
        return count

    def count_failed_attempts(self, invoice_id: str) -> int:
        """Count real failed attempts (exclude stale lock releases and successes).

        Only counts jobs with status='failed' whose error_message is a real
        processing error, not a stale-lock cleanup.  Completed and running
        jobs are intentionally excluded so that reprocessing a previously
        successful invoice does not hit the max-attempts guard.
        """
        result = (
            self._db.client.table(TABLE)
            .select("id", count="exact")  # type: ignore[arg-type]
            .eq("invoice_id", invoice_id)
            .eq("status", "failed")
            .not_.like("error_message", "Stale lock released%")  # type: ignore[union-attr]
            .execute()
        )
        return result.count or 0

    def get_last_error(self, invoice_id: str) -> str | None:
        """Get the error message from the most recent real failed job.

        Excludes stale lock releases so the reported error is actionable.
        """
        result = (
            self._db.client.table(TABLE)
            .select("error_message")
            .eq("invoice_id", invoice_id)
            .eq("status", "failed")
            .not_.like("error_message", "Stale lock released%")  # type: ignore[union-attr]
            .order("completed_at", desc=True)
            .limit(1)
            .execute()
        )
        rows: list[dict[str, Any]] = result.data or []  # type: ignore[assignment]
        if not rows:
            return None
        return rows[0].get("error_message")

    @staticmethod
    def _to_model(row: dict[str, Any]) -> ProcessingJob:
        return ProcessingJob(
            id=row["id"],
            invoice_id=row["invoice_id"],
            attempt=row["attempt"],
            status=row["status"],
            stage=row.get("stage"),
            started_at=row.get("started_at"),
            completed_at=row.get("completed_at"),
            error_message=row.get("error_message"),
        )
