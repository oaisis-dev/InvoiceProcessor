from __future__ import annotations

import logging
from typing import Any

from shared.db import SupabaseClientManager
from shared.models import LineItem

logger = logging.getLogger(__name__)

TABLE = "invoice_line_items"


class LineItemRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def bulk_upsert(self, invoice_id: str, items: list[dict[str, Any]]) -> int:
        """Atomic delete+insert via RPC (single transaction in Postgres)."""
        result = self._db.client.rpc(
            "upsert_line_items",
            {"p_invoice_id": invoice_id, "p_items": items},  # Pass as list, not json.dumps
        ).execute()
        count = result.data if isinstance(result.data, int) else 0
        logger.info("Upserted %d line items for invoice %s", count, invoice_id)
        return count

    def has_classified_items(self, invoice_id: str) -> bool:
        """Check if line items exist with non-null category (idempotency check)."""
        result = (
            self._db.client.table(TABLE)
            .select("id", count="exact")  # type: ignore[arg-type]
            .eq("invoice_id", invoice_id)
            .not_.is_("category", "null")
            .execute()
        )
        return (result.count or 0) > 0

    def get_by_invoice_id(self, invoice_id: str) -> list[LineItem]:
        result = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("invoice_id", invoice_id)
            .order("sort_order")
            .execute()
        )
        rows: list[dict[str, Any]] = result.data or []  # type: ignore[assignment]
        return [self._to_model(row) for row in rows]

    def update_normalization(
        self,
        line_item_id: str,
        normalized_payload: dict[str, Any],
        unresolved_labels: list[str],
        excluded_labels: list[str],
        matched_mapping_ids: list[str],
        normalization_status: str = "completed",
        account: int | None = None,
        sub_account: int | None = None,
    ) -> None:
        """Update normalization columns on a single line item."""
        data: dict[str, Any] = {
            "normalized_payload": normalized_payload,
            "unresolved_labels": unresolved_labels,
            "excluded_labels": excluded_labels,
            "matched_mapping_ids": matched_mapping_ids,
            "normalization_status": normalization_status,
            "account": account,
            "sub_account": sub_account,
        }
        self._db.client.table(TABLE).update(data).eq("id", line_item_id).execute()

    @staticmethod
    def _to_model(row: dict[str, Any]) -> LineItem:
        return LineItem(
            id=row["id"],
            invoice_id=row["invoice_id"],
            sort_order=row["sort_order"],
            quantity=float(row["quantity"]) if row.get("quantity") else None,
            size=row.get("size"),
            unit=row.get("unit"),
            description=row.get("description"),
            item_code=row.get("item_code"),
            unit_price=float(row["unit_price"]) if row.get("unit_price") else None,
            extended_price=float(row["extended_price"]) if row.get("extended_price") else None,
            tax_amount=float(row["tax_amount"]) if row.get("tax_amount") else None,
            category=row.get("category"),
            account=row.get("account"),
            sub_account=row.get("sub_account"),
            extra=row.get("extra") or {},
            raw_payload=row.get("raw_payload") or [],
            normalized_payload=row.get("normalized_payload") or {},
            normalization_status=row.get("normalization_status", "pending"),
            unresolved_labels=row.get("unresolved_labels") or [],
            excluded_labels=row.get("excluded_labels") or [],
            matched_mapping_ids=row.get("matched_mapping_ids") or [],
        )
