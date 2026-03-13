"""Processing job tools -- job locking, lifecycle, and crash recovery."""

from __future__ import annotations

from shared.repositories.processing_job_repo import ProcessingJobRepository

from src.main import db, mcp

_repo = ProcessingJobRepository(db)


@mcp.tool()
def acquire_job_lock(invoice_id: str, attempt: int = 1) -> dict[str, str | None]:
    """Acquire a processing lock for an invoice. Returns job_id or null.

    Uses an atomic Postgres RPC — only one worker/agent can hold the lock.
    """
    job_id = _repo.acquire_lock(invoice_id, attempt)
    return {"job_id": job_id, "invoice_id": invoice_id}


@mcp.tool()
def update_job_stage(job_id: str, stage: str) -> dict[str, str]:
    """Update the current processing stage of a job (breadcrumb for crash recovery)."""
    _repo.update_stage(job_id, stage)
    return {"status": "ok", "job_id": job_id, "stage": stage}


@mcp.tool()
def complete_job(job_id: str) -> dict[str, str]:
    """Mark a processing job as completed."""
    _repo.complete(job_id)
    return {"status": "ok", "job_id": job_id}


@mcp.tool()
def fail_job(job_id: str, error_message: str) -> dict[str, str]:
    """Mark a processing job as failed with an error message."""
    _repo.fail(job_id, error_message)
    return {"status": "ok", "job_id": job_id}


@mcp.tool()
def release_stale_locks(invoice_id: str, stale_minutes: int = 15) -> dict[str, str | int]:
    """Release processing locks older than stale_minutes. Returns count released.

    Call before acquiring a new lock to clean up after crashed workers.
    """
    count = _repo.release_stale_locks(invoice_id, stale_minutes)
    return {"status": "ok", "invoice_id": invoice_id, "released_count": count}
