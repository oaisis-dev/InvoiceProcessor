from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from src.domain.enums import InvoiceStatus
from src.domain.models import InvoiceRecord
from src.repositories.base import SupabaseClientManager
from src.utils.logging import get_logger

logger = get_logger(__name__)

TABLE = "invoices"


class InvoiceRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def get_by_id(self, invoice_id: str) -> InvoiceRecord | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("id", invoice_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        row: dict[str, Any] = response.data  # type: ignore[assignment]
        return self._to_record(row)

    def update_status(
        self,
        invoice_id: str,
        status: str,
        error_message: str | None = None,
    ) -> None:
        data: dict[str, Any] = {"status": status}
        if error_message is not None:
            data["error_message"] = error_message
        self._db.client.table(TABLE).update(data).eq("id", invoice_id).execute()
        logger.info("Invoice %s status → %s", invoice_id, status)

    def update_processing_stage(self, invoice_id: str, stage: str) -> None:
        self._db.client.table(TABLE).update(
            {"processing_stage": stage}
        ).eq("id", invoice_id).execute()

    def store_raw_text(
        self, invoice_id: str, raw_text: str, confidence: float
    ) -> None:
        self._db.client.table(TABLE).update(
            {
                "raw_text": raw_text,
                "confidence_scores": {"ocr": confidence},
            }
        ).eq("id", invoice_id).execute()
        logger.info("Stored OCR text for invoice %s (confidence=%.2f)", invoice_id, confidence)

    def store_extraction_results(
        self,
        invoice_id: str,
        metadata: dict[str, Any],
        vendor_name: str | None,
        invoice_number: str | None,
        invoice_date: str | None,
        total_amount: float | None,
    ) -> None:
        data: dict[str, Any] = {"metadata": metadata}
        if vendor_name is not None:
            data["vendor_name"] = vendor_name
        if invoice_number is not None:
            data["invoice_number"] = invoice_number
        if invoice_date is not None:
            data["invoice_date"] = invoice_date
        if total_amount is not None:
            data["total_amount"] = total_amount
        self._db.client.table(TABLE).update(data).eq("id", invoice_id).execute()
        logger.info("Stored extraction results for invoice %s", invoice_id)

    def update_metadata(self, invoice_id: str, updates: dict[str, Any]) -> None:
        """Merge updates into existing metadata JSONB column."""
        response = (
            self._db.client.table(TABLE)
            .select("metadata")
            .eq("id", invoice_id)
            .maybe_single()
            .execute()
        )
        current: dict[str, Any] = {}
        if response and response.data:
            current = response.data.get("metadata") or {}  # type: ignore[union-attr,assignment]
        current.update(updates)
        self._db.client.table(TABLE).update(
            {"metadata": current}
        ).eq("id", invoice_id).execute()
        logger.info("Updated metadata for invoice %s: keys=%s", invoice_id, list(updates.keys()))

    def update_progress(self, invoice_id: str, progress: int) -> None:
        self._db.client.table(TABLE).update(
            {"progress": progress}
        ).eq("id", invoice_id).execute()

    def set_processed_at(self, invoice_id: str, timestamp: datetime | None = None) -> None:
        ts = timestamp or datetime.now(timezone.utc)
        self._db.client.table(TABLE).update(
            {"processed_at": ts.isoformat()}
        ).eq("id", invoice_id).execute()

    def insert(
        self,
        invoice_id: str,
        org_id: str,
        original_filename: str,
        stored_path: str,
        source: str,
        status: str = InvoiceStatus.queued.value,
    ) -> None:
        """Insert a new invoice row (used by email intake)."""
        now = datetime.now(timezone.utc).isoformat()
        data: dict[str, Any] = {
            "id": invoice_id,
            "org_id": org_id,
            "original_filename": original_filename,
            "stored_path": stored_path,
            "source": source,
            "status": status,
            "uploaded_at": now,
        }
        self._db.client.table(TABLE).insert(data).execute()
        logger.info("Inserted invoice %s (source=%s)", invoice_id, source)

    @staticmethod
    def _to_record(row: dict[str, Any]) -> InvoiceRecord:
        return InvoiceRecord(
            id=row["id"],
            org_id=row["org_id"],
            status=row["status"],
            source=row["source"],
            original_filename=row["original_filename"],
            stored_path=row["stored_path"],
            location_id=row.get("location_id"),
            processing_stage=row.get("processing_stage"),
            vendor_name=row.get("vendor_name"),
            invoice_number=row.get("invoice_number"),
            invoice_date=row.get("invoice_date"),
            total_amount=float(row["total_amount"]) if row.get("total_amount") else None,
            metadata=row.get("metadata") or {},
            raw_text=row.get("raw_text"),
            confidence_scores=row.get("confidence_scores"),
            error_message=row.get("error_message"),
            progress=row.get("progress", 0),
        )
