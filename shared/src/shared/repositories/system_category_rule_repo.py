"""Repository for system_category_rules table (system, no org scope)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager
from shared.models import SystemCategoryRule

TABLE = "system_category_rules"


class SystemCategoryRuleRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_active(self) -> list[SystemCategoryRule]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("is_active", True)
            .order("priority", desc=True)
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def get_by_id(self, rule_id: str) -> SystemCategoryRule | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("id", rule_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def create(self, data: dict[str, Any]) -> SystemCategoryRule:
        response = self._db.client.table(TABLE).insert(data).execute()
        return self._to_model(response.data[0])

    def update(self, rule_id: str, data: dict[str, Any]) -> SystemCategoryRule:
        response = (
            self._db.client.table(TABLE).update(data).eq("id", rule_id).execute()
        )
        return self._to_model(response.data[0])

    @staticmethod
    def _to_model(row: dict[str, Any]) -> SystemCategoryRule:
        return SystemCategoryRule(
            id=row["id"],
            category_id=row["category_id"],
            match_mode=row.get("match_mode", "contains"),
            match_source=row.get("match_source", "description"),
            match_value=row.get("match_value", ""),
            vendor_name_pattern=row.get("vendor_name_pattern"),
            priority=row.get("priority", 0),
            is_active=row.get("is_active", True),
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )
