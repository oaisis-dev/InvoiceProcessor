"""Line item tools — save/get line items for an invoice."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any

from shared.repositories.line_item_repo import LineItemRepository

from src.main import db, mcp

_repo = LineItemRepository(db)


@mcp.tool()
def save_line_items(invoice_id: str, items: list[dict[str, Any]]) -> dict[str, Any]:
    """Atomic upsert of line items for an invoice (delete existing + insert new)."""
    count = _repo.bulk_upsert(invoice_id, items)
    return {"status": "ok", "invoice_id": invoice_id, "count": count}


@mcp.tool()
def has_classified_items(invoice_id: str) -> dict[str, bool]:
    """Check if line items already have categories assigned (idempotency guard)."""
    result = _repo.has_classified_items(invoice_id)
    return {"has_classified": result}


@mcp.tool()
def get_line_items(invoice_id: str) -> list[dict[str, Any]]:
    """Get all line items for an invoice, ordered by sort_order."""
    items = _repo.get_by_invoice_id(invoice_id)
    return [asdict(item) for item in items]
