"""Invoice data tools — get, save results, query."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any

from shared.repositories.invoice_repo import InvoiceRepository

from src.main import db, mcp

_repo = InvoiceRepository(db)


@mcp.tool()
def get_invoice(invoice_id: str) -> dict[str, Any]:
    """Get invoice by ID. Returns all invoice fields or an error."""
    record = _repo.get_by_id(invoice_id)
    if not record:
        return {"error": f"Invoice {invoice_id} not found"}
    result = asdict(record)
    # Remove non-serializable/in-memory fields
    result.pop("pdf_bytes", None)
    result.pop("page_texts", None)
    # Convert datetimes to ISO strings
    for key in ("uploaded_at", "processed_at"):
        if result.get(key):
            result[key] = result[key].isoformat()
    return result


@mcp.tool()
def save_invoice_result(
    invoice_id: str,
    status: str,
    vendor_name: str | None = None,
    invoice_number: str | None = None,
    invoice_date: str | None = None,
    total_amount: float | None = None,
    metadata: dict[str, Any] | None = None,
    error_message: str | None = None,
) -> dict[str, str]:
    """Save extraction results and update invoice status."""
    if metadata:
        _repo.store_extraction_results(
            invoice_id=invoice_id,
            metadata=metadata,
            vendor_name=vendor_name,
            invoice_number=invoice_number,
            invoice_date=invoice_date,
            total_amount=total_amount,
        )
    _repo.update_status(invoice_id, status, error_message=error_message)
    _repo.set_processed_at(invoice_id)
    return {"status": "ok", "invoice_id": invoice_id}


@mcp.tool()
def create_invoice(
    invoice_id: str,
    org_id: str,
    original_filename: str,
    stored_path: str,
    source: str,
    status: str = "queued",
    location_id: str | None = None,
    file_hash: str | None = None,
) -> dict[str, str]:
    """Create a new invoice record (used by email intake and file upload)."""
    _repo.insert(
        invoice_id=invoice_id,
        org_id=org_id,
        original_filename=original_filename,
        stored_path=stored_path,
        source=source,
        status=status,
        location_id=location_id,
        file_hash=file_hash,
    )
    return {"status": "ok", "invoice_id": invoice_id}


@mcp.tool()
def find_recent_by_file_hash(
    org_id: str,
    location_id: str,
    file_hash: str,
    uploaded_after: str,
) -> dict[str, str | None]:
    """Find a recent invoice with the same file hash (dedup check for email intake).

    Returns {match_id: "inv-xxx"} or {match_id: null}.
    """
    match_id = _repo.find_recent_by_file_hash(org_id, location_id, file_hash, uploaded_after)
    return {"match_id": match_id}


@mcp.tool()
def update_total_mismatch_flag(invoice_id: str, has_mismatch: bool) -> dict[str, str]:
    """Flag an invoice where line item totals don't add up to the header total."""
    _repo.update_has_total_mismatch(invoice_id, has_mismatch)
    return {"status": "ok", "invoice_id": invoice_id}


@mcp.tool()
def update_non_invoice_flag(invoice_id: str, is_non_invoice: bool) -> dict[str, str]:
    """Flag a document as not being an invoice (e.g., a credit memo, packing slip)."""
    _repo.update_non_invoice_flag(invoice_id, is_non_invoice)
    return {"status": "ok", "invoice_id": invoice_id}


@mcp.tool()
def get_duplicate_group(group_id: str) -> list[dict[str, Any]]:
    """Get all invoices in a duplicate group (for UI review)."""
    return _repo.get_duplicate_group(group_id)


@mcp.tool()
def query_invoices(
    org_id: str,
    status: str | None = None,
    vendor_name: str | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    """Query invoices by org, optionally filtered by status and vendor."""
    query = (
        db.client.table("invoices")
        .select("id, org_id, status, vendor_name, invoice_number, invoice_date, "
                "total_amount, source, uploaded_at, processed_at")
        .eq("org_id", org_id)
    )
    if status:
        query = query.eq("status", status)
    if vendor_name:
        query = query.ilike("vendor_name", f"%{vendor_name}%")
    query = query.order("uploaded_at", desc=True).limit(limit)
    response = query.execute()
    return response.data or []
