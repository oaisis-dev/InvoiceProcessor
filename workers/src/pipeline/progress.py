"""ProgressTracker — 0-100 progress updates to DB."""

from __future__ import annotations

from shared.repositories.invoice_repo import InvoiceRepository

from src.utils.logging import get_logger

logger = get_logger(__name__)


class ProgressTracker:
    """Tracks pipeline progress and persists to DB."""

    def __init__(self, invoice_repo: InvoiceRepository) -> None:
        self._repo = invoice_repo
        self._current = 0

    @property
    def current(self) -> int:
        return self._current

    def advance(self, invoice_id: str, weight: int) -> None:
        """Advance progress by the given weight (portion of 100)."""
        self._current = min(self._current + weight, 100)
        self._repo.update_progress(invoice_id, self._current)
        logger.debug("Progress for %s: %d%%", invoice_id, self._current)

    def complete(self, invoice_id: str) -> None:
        """Set progress to 100%."""
        self._current = 100
        self._repo.update_progress(invoice_id, 100)
        logger.info("Progress for %s: 100%%", invoice_id)
