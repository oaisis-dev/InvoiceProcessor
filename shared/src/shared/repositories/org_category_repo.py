"""Repository for org_categories table (org-scoped)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager
from shared.models import OrgCategory

TABLE = "org_categories"


class OrgCategoryRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_active(self, org_id: str) -> list[OrgCategory]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("is_active", True)
            .order("sort_order")
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def list_all(self, org_id: str) -> list[OrgCategory]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .order("sort_order")
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def get_by_id(self, org_id: str, category_id: str) -> OrgCategory | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("id", category_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def find_by_code(self, org_id: str, code: str) -> OrgCategory | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .ilike("code", code)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def create(self, data: dict[str, Any]) -> OrgCategory:
        response = self._db.client.table(TABLE).insert(data).execute()
        return self._to_model(response.data[0])

    def update(
        self, org_id: str, category_id: str, data: dict[str, Any]
    ) -> OrgCategory:
        response = (
            self._db.client.table(TABLE)
            .update(data)
            .eq("org_id", org_id)
            .eq("id", category_id)
            .execute()
        )
        return self._to_model(response.data[0])

    def delete(self, org_id: str, category_id: str) -> None:
        self._db.client.table(TABLE).delete().eq("org_id", org_id).eq(
            "id", category_id
        ).execute()

    @staticmethod
    def _to_model(row: dict[str, Any]) -> OrgCategory:
        return OrgCategory(
            id=row["id"],
            org_id=row["org_id"],
            code=row["code"],
            display_name=row["display_name"],
            source_system_category_id=row.get("source_system_category_id"),
            description=row.get("description"),
            default_account=row.get("default_account"),
            default_sub_account=row.get("default_sub_account"),
            sort_order=row.get("sort_order", 0),
            is_active=row.get("is_active", True),
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )
