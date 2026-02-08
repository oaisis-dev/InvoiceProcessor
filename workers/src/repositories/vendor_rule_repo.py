from __future__ import annotations

from typing import Any

from src.repositories.base import SupabaseClientManager
from src.utils.logging import get_logger

logger = get_logger(__name__)

TABLE = "vendor_rules"


class VendorRuleRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def get_category_overrides(
        self, org_id: str, vendor_name: str
    ) -> dict[str, dict[str, Any]]:
        """Read category_overrides JSONB from vendor_rules table."""
        response = (
            self._db.client.table(TABLE)
            .select("category_overrides")
            .eq("org_id", org_id)
            .ilike("vendor_name", vendor_name)
            .eq("is_active", True)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            logger.info("No vendor rule found for org=%s vendor=%s", org_id, vendor_name)
            return {}
        row: dict[str, Any] = response.data  # type: ignore[assignment]
        return row.get("category_overrides") or {}

    def get_account_mapping(
        self, org_id: str, vendor_name: str
    ) -> dict[str, dict[str, int | None]]:
        """
        Returns {category: {account: int, sub_account: int}} mapping.

        Reads from category_overrides JSONB. Each key is a category name,
        each value is {"account": int, "sub_account": int}.
        """
        overrides = self.get_category_overrides(org_id, vendor_name)
        mapping: dict[str, dict[str, int | None]] = {}
        for category, config in overrides.items():
            if isinstance(config, dict):
                mapping[category] = {
                    "account": config.get("account"),
                    "sub_account": config.get("sub_account"),
                }
        return mapping
