"""Repository for system_categories table (system, no org scope)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager
from shared.models import SystemCategory

TABLE = "system_categories"


class SystemCategoryRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_active(self) -> list[SystemCategory]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("is_active", True)
            .order("sort_order")
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def get_by_id(self, category_id: str) -> SystemCategory | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("id", category_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def get_by_code(self, code: str) -> SystemCategory | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("code", code)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def create(self, data: dict[str, Any]) -> SystemCategory:
        response = self._db.client.table(TABLE).insert(data).execute()
        return self._to_model(response.data[0])

    def update(self, category_id: str, data: dict[str, Any]) -> SystemCategory:
        response = (
            self._db.client.table(TABLE).update(data).eq("id", category_id).execute()
        )
        return self._to_model(response.data[0])

    @staticmethod
    def _to_model(row: dict[str, Any]) -> SystemCategory:
        return SystemCategory(
            id=row["id"],
            code=row["code"],
            display_name=row["display_name"],
            description=row.get("description"),
            default_account=row.get("default_account"),
            default_sub_account=row.get("default_sub_account"),
            sort_order=row.get("sort_order", 0),
            is_active=row.get("is_active", True),
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )
