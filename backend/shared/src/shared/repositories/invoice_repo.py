from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

from shared.db import SupabaseClientManager
from shared.enums import InvoiceStatus
from shared.models import InvoiceRecord

logger = logging.getLogger(__name__)

TABLE = "invoices"


def _parse_ts(value: str | None) -> datetime | None:
    """Parse an ISO-8601 timestamp string from Supabase into a datetime."""
    if not value:
        return None
    return datetime.fromisoformat(value)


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
        logger.info("Invoice %s status -> %s", invoice_id, status)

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
        detected_settings: dict[str, str] | None = None,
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
        if detected_settings:
            data["detected_settings"] = detected_settings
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
        ts = timestamp or datetime.now(UTC)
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
        location_id: str | None = None,
        file_hash: str | None = None,
    ) -> None:
        """Insert a new invoice row (used by email intake)."""
        now = datetime.now(UTC).isoformat()
        data: dict[str, Any] = {
            "id": invoice_id,
            "org_id": org_id,
            "original_filename": original_filename,
            "stored_path": stored_path,
            "source": source,
            "status": status,
            "uploaded_at": now,
        }
        if location_id is not None:
            data["location_id"] = location_id
        if file_hash is not None:
            data["file_hash"] = file_hash
        self._db.client.table(TABLE).insert(data).execute()
        logger.info("Inserted invoice %s (source=%s)", invoice_id, source)

    def find_recent_by_file_hash(
        self,
        org_id: str,
        location_id: str,
        file_hash: str,
        uploaded_after: str,
    ) -> str | None:
        query = (
            self._db.client.table(TABLE)
            .select("id")
            .eq("org_id", org_id)
            .eq("location_id", location_id)
            .eq("file_hash", file_hash)
            .gte("uploaded_at", uploaded_after)
            .order("uploaded_at", desc=True)
            .limit(1)
        )
        response = query.execute()
        rows: list[dict[str, Any]] = response.data or []  # type: ignore[assignment]
        if not rows:
            return None
        return rows[0].get("id")

    def update_has_total_mismatch(self, invoice_id: str, has_mismatch: bool) -> None:
        self._db.client.table(TABLE).update(
            {"has_total_mismatch": has_mismatch}
        ).eq("id", invoice_id).execute()
        logger.info("Invoice %s has_total_mismatch -> %s", invoice_id, has_mismatch)

    def update_non_invoice_flag(self, invoice_id: str, is_non_invoice: bool) -> None:
        self._db.client.table(TABLE).update(
            {"is_non_invoice": is_non_invoice}
        ).eq("id", invoice_id).execute()
        logger.info("Invoice %s is_non_invoice -> %s", invoice_id, is_non_invoice)

    # ---- Normalization methods -----------------------------------------------

    def store_raw_extraction(
        self, invoice_id: str, raw_extraction: dict[str, Any]
    ) -> None:
        """Save the raw LLM extraction verbatim for later re-normalization."""
        self._db.client.table(TABLE).update(
            {"raw_extraction": raw_extraction}
        ).eq("id", invoice_id).execute()
        logger.info("Stored raw_extraction for invoice %s", invoice_id)

    def store_normalization_results(
        self,
        invoice_id: str,
        normalized_document: dict[str, Any],
        normalization_status: str,
        config_version: int | None = None,
        promoted_columns: dict[str, Any] | None = None,
    ) -> None:
        """Persist normalization output and promoted columns."""
        data: dict[str, Any] = {
            "normalized_document": normalized_document,
            "normalization_status": normalization_status,
        }
        if config_version is not None:
            data["normalized_with_config_version"] = config_version
        if promoted_columns:
            for col, value in promoted_columns.items():
                data[col] = value
        self._db.client.table(TABLE).update(data).eq("id", invoice_id).execute()
        logger.info(
            "Stored normalization results for invoice %s (status=%s)",
            invoice_id, normalization_status,
        )

    # ---- Duplicate detection methods ----------------------------------------

    def find_duplicates(
        self,
        org_id: str,
        vendor_name: str,
        invoice_number: str,
        exclude_id: str,
    ) -> list[InvoiceRecord]:
        """Find invoices with matching org + vendor + invoice number (case-insensitive).

        Special characters in vendor_name/invoice_number are escaped to prevent
        ilike pattern injection (% and _ characters).
        """
        safe_vendor = vendor_name.replace("%", r"\%").replace("_", r"\_")
        safe_number = invoice_number.replace("%", r"\%").replace("_", r"\_")

        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .ilike("vendor_name", safe_vendor)
            .ilike("invoice_number", safe_number)
            .neq("id", exclude_id)
            .neq("status", "cancelled")
            .execute()
        )
        rows: list[dict[str, Any]] = response.data  # type: ignore[assignment]
        return [self._to_record(row) for row in rows]

    def update_duplicate_status(
        self,
        invoice_id: str,
        status: str | None = None,
        duplicate_of: str | None = None,
        duplicate_group_id: str | None = None,
    ) -> None:
        updates: dict[str, Any] = {}
        if status is not None:
            updates["duplicate_status"] = status
        if duplicate_of is not None:
            updates["duplicate_of"] = duplicate_of
        if duplicate_group_id is not None:
            updates["duplicate_group_id"] = duplicate_group_id

        if updates:
            self._db.client.table(TABLE).update(updates).eq(
                "id", invoice_id
            ).execute()
            logger.info(
                "Duplicate status for invoice %s -> %s", invoice_id, updates
            )

    def get_duplicate_group(self, group_id: str) -> list[dict[str, Any]]:
        """Fetch summary of all invoices in a duplicate group (for UI)."""
        response = (
            self._db.client.table(TABLE)
            .select(
                "id, vendor_name, invoice_number, invoice_date, total_amount, "
                "status, source, duplicate_status, uploaded_at"
            )
            .eq("duplicate_group_id", group_id)
            .order("uploaded_at")
            .execute()
        )
        result: list[dict[str, Any]] = response.data  # type: ignore[assignment]
        return result

    def advisory_lock(self, key: int) -> None:
        """Acquire a Postgres session-level advisory lock for dedup serialization."""
        self._db.client.rpc(
            "advisory_lock_invoice_dedup", {"lock_key": key}
        ).execute()

    def advisory_unlock(self, key: int) -> None:
        """Release a Postgres session-level advisory lock."""
        self._db.client.rpc(
            "advisory_unlock_invoice_dedup", {"lock_key": key}
        ).execute()

    # ---- Internal helpers ---------------------------------------------------

    @staticmethod
    def _to_record(row: dict[str, Any]) -> InvoiceRecord:
        return InvoiceRecord(
            id=row["id"],
            org_id=row["org_id"],
            status=row["status"],
            source=row["source"],
            original_filename=row["original_filename"],
            stored_path=row["stored_path"],
            file_hash=row.get("file_hash"),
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
            uploaded_at=_parse_ts(row.get("uploaded_at")),
            processed_at=_parse_ts(row.get("processed_at")),
            duplicate_status=row.get("duplicate_status", "unchecked"),
            duplicate_of=row.get("duplicate_of"),
            duplicate_group_id=row.get("duplicate_group_id"),
            has_total_mismatch=bool(row.get("has_total_mismatch", False)),
            is_non_invoice=bool(row.get("is_non_invoice", False)),
            raw_extraction=row.get("raw_extraction") or {},
            normalized_document=row.get("normalized_document") or {},
            normalization_status=row.get("normalization_status", "pending"),
            normalized_with_config_version=row.get("normalized_with_config_version"),
            needs_reexport=bool(row.get("needs_reexport", False)),
            detected_settings=row.get("detected_settings") or {},
        )
