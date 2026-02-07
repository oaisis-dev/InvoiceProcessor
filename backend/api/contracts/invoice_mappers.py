from datetime import datetime
from typing import Any

from bson import ObjectId

from api.contracts.invoice_models import (
    DashboardStats,
    InvoiceDetail,
    InvoiceStatus,
    InvoiceStatusPayload,
    InvoiceSummary,
    ProcessingHistoryRecord,
)

STATUS_ALIASES = {
    "pushed_to_excel": "exported",
    "pushed": "exported",
    "verified": "approved",
    "needs_review": "ready_for_review",
    "ready_for_review": "ready_for_review",
    "draft": "uploaded",
    "pending": "queued",
}


def normalize_status(raw_status: str | None) -> InvoiceStatus:
    if not raw_status:
        return InvoiceStatus.uploaded

    key = raw_status.strip().lower().replace(" ", "_")
    key = STATUS_ALIASES.get(key, key)

    try:
        return InvoiceStatus(key)
    except ValueError:
        return InvoiceStatus.failed


def _get_nested(metadata: dict[str, Any] | None, path: list[str]) -> Any:
    current: Any = metadata or {}
    for part in path:
        if not isinstance(current, dict):
            return None
        current = current.get(part)
    return current


def _parse_amount(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        try:
            return float(value.replace(",", "").strip())
        except ValueError:
            return None
    return None


def _resolve_invoice_id(doc: dict[str, Any]) -> str:
    metadata = doc.get("metadata") or {}
    invoice_number = _get_nested(metadata, ["Invoice Information", "number"])
    if invoice_number:
        return str(invoice_number)

    file_id = doc.get("file_id")
    if file_id:
        return str(file_id)

    return str(doc.get("_id"))


def to_invoice_summary(doc: dict[str, Any]) -> InvoiceSummary:
    metadata = doc.get("metadata") or {}
    vendor_name = _get_nested(metadata, ["Vendor Information", "name"])
    invoice_date = _get_nested(metadata, ["Invoice Information", "date"])
    total = _get_nested(metadata, ["Invoice Information", "total"])

    return InvoiceSummary(
        id=str(doc.get("_id")),
        invoice_id=_resolve_invoice_id(doc),
        vendor_name=str(vendor_name) if vendor_name else None,
        invoice_date=str(invoice_date) if invoice_date else None,
        total_amount=_parse_amount(total),
        status=normalize_status(doc.get("status")),
        confidence=None,
    )


def to_invoice_detail(doc: dict[str, Any], line_items: list[dict[str, Any]]) -> InvoiceDetail:
    summary = to_invoice_summary(doc)
    return InvoiceDetail(
        **summary.model_dump(),
        metadata=doc.get("metadata"),
        line_items=line_items,
        original_filename=doc.get("original_filename"),
        stored_filename=doc.get("stored_filename"),
        processing_stage=doc.get("processing_stage"),
        error_message=doc.get("error_message"),
    )


def to_processing_history_record(doc: dict[str, Any]) -> ProcessingHistoryRecord:
    metadata = doc.get("metadata") or {}
    vendor_name = _get_nested(metadata, ["Vendor Information", "name"])
    invoice_date = _get_nested(metadata, ["Invoice Information", "date"])
    total = _get_nested(metadata, ["Invoice Information", "total"])

    processed_at = doc.get("processed_at")
    if not processed_at and isinstance(doc.get("_id"), ObjectId):
        processed_at = doc["_id"].generation_time
    if isinstance(processed_at, datetime):
        processed_at = processed_at.isoformat()

    return ProcessingHistoryRecord(
        id=str(doc.get("_id")),
        invoice_id=_resolve_invoice_id(doc),
        vendor_name=str(vendor_name) if vendor_name else None,
        invoice_date=str(invoice_date) if invoice_date else None,
        processed_at=str(processed_at) if processed_at else None,
        total_amount=_parse_amount(total),
        confidence=None,
        status=normalize_status(doc.get("status")),
        destination=None,
    )


def to_invoice_status_payload(doc: dict[str, Any], invoice_id: str) -> InvoiceStatusPayload:
    return InvoiceStatusPayload(
        id=invoice_id,
        status=normalize_status(doc.get("status")),
        processing_stage=doc.get("processing_stage"),
        error_message=doc.get("error_message"),
    )


def build_dashboard_stats(
    total_invoices: int,
    processed_today: int,
    pending_review: int,
    approved: int,
    failed: int,
    processing: int,
    queued: int,
    uploaded: int,
    cancelled: int,
    exported: int,
) -> DashboardStats:
    return DashboardStats(
        total_invoices=total_invoices,
        processed_today=processed_today,
        pending_review=pending_review,
        approved=approved,
        failed=failed,
        processing=processing,
        queued=queued,
        uploaded=uploaded,
        cancelled=cancelled,
        exported=exported,
    )
