"""Duplicate detection tools — find duplicates and advisory locking."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any

from shared.repositories.invoice_repo import InvoiceRepository

from src.main import db, mcp

_repo = InvoiceRepository(db)


@mcp.tool()
def find_duplicates(
    org_id: str,
    vendor_name: str,
    invoice_number: str,
    exclude_id: str,
) -> list[dict[str, Any]]:
    """Find invoices with matching org + vendor + invoice number (case-insensitive).

    Returns list of matching invoice records, excluding the given invoice ID.
    """
    records = _repo.find_duplicates(org_id, vendor_name, invoice_number, exclude_id)
    results = []
    for r in records:
        d = asdict(r)
        d.pop("pdf_bytes", None)
        d.pop("page_texts", None)
        for key in ("uploaded_at", "processed_at"):
            if d.get(key):
                d[key] = d[key].isoformat()
        results.append(d)
    return results


@mcp.tool()
def update_duplicate_status(
    invoice_id: str,
    duplicate_status: str,
    duplicate_of: str | None = None,
    duplicate_group_id: str | None = None,
) -> dict[str, str]:
    """Update the duplicate detection status for an invoice."""
    _repo.update_duplicate_status(
        invoice_id,
        status=duplicate_status,
        duplicate_of=duplicate_of,
        duplicate_group_id=duplicate_group_id,
    )
    return {"status": "ok", "invoice_id": invoice_id}


@mcp.tool()
def advisory_lock(key: int) -> dict[str, str]:
    """Acquire a Postgres advisory lock for dedup serialization."""
    _repo.advisory_lock(key)
    return {"status": "locked", "key": str(key)}


@mcp.tool()
def advisory_unlock(key: int) -> dict[str, str]:
    """Release a Postgres advisory lock."""
    _repo.advisory_unlock(key)
    return {"status": "unlocked", "key": str(key)}
