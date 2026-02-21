from __future__ import annotations

from typing import Any

from src.domain.models import LineItem
from src.repositories.base import SupabaseClientManager
from src.utils.logging import get_logger

logger = get_logger(__name__)

TABLE = "invoice_line_items"


class LineItemRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def bulk_upsert(self, invoice_id: str, items: list[dict[str, Any]]) -> int:
        """Atomic delete+insert via RPC (single transaction in Postgres)."""
        if items:
            sample = items[0]
            logger.info(
                "bulk_upsert payload keys: %s, tax_amount=%s",
                list(sample.keys()),
                sample.get("tax_amount"),
            )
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
        )
