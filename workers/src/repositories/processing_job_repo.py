from __future__ import annotations

from datetime import datetime, timezone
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
                "completed_at": datetime.now(timezone.utc).isoformat(),
            }
        ).eq("id", job_id).execute()
        logger.info("Job %s completed", job_id)

    def fail(self, job_id: str, error_message: str) -> None:
        self._db.client.table(TABLE).update(
            {
                "status": "failed",
                "error_message": error_message,
                "completed_at": datetime.now(timezone.utc).isoformat(),
            }
        ).eq("id", job_id).execute()
        logger.info("Job %s failed: %s", job_id, error_message)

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
