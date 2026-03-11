"""Progress tracking tools — update invoice processing stage and progress."""

from __future__ import annotations

from src.main import mcp
from shared.repositories.invoice_repo import InvoiceRepository
from src.main import db

_repo = InvoiceRepository(db)


@mcp.tool()
def update_progress(invoice_id: str, stage: str, progress: int) -> dict[str, str]:
    """Update the processing stage and progress percentage for an invoice."""
    _repo.update_processing_stage(invoice_id, stage)
    _repo.update_progress(invoice_id, progress)
    return {"status": "ok", "invoice_id": invoice_id, "stage": stage, "progress": str(progress)}


@mcp.tool()
def update_invoice_status(
    invoice_id: str, status: str, error_message: str | None = None
) -> dict[str, str]:
    """Update the status of an invoice (e.g., processing, ready_for_review, failed)."""
    _repo.update_status(invoice_id, status, error_message=error_message)
    return {"status": "ok", "invoice_id": invoice_id, "new_status": status}


@mcp.tool()
def update_invoice_metadata(invoice_id: str, updates: dict[str, object]) -> dict[str, str]:
    """Merge key-value updates into the invoice's metadata JSONB column."""
    _repo.update_metadata(invoice_id, updates)  # type: ignore[arg-type]
    return {"status": "ok", "invoice_id": invoice_id}


@mcp.tool()
def store_raw_text(invoice_id: str, raw_text: str, confidence: float) -> dict[str, str]:
    """Store OCR raw text and confidence score for an invoice."""
    _repo.store_raw_text(invoice_id, raw_text, confidence)
    return {"status": "ok", "invoice_id": invoice_id}
