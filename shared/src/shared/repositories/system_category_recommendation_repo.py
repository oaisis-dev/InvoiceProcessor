"""Repository for system_category_recommendations table (system, no org scope)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager
from shared.models import SystemCategoryRecommendation

TABLE = "system_category_recommendations"


class SystemCategoryRecommendationRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_pending(self) -> list[SystemCategoryRecommendation]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("status", "pending")
            .order("org_count", desc=True)
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def get_by_id(self, rec_id: str) -> SystemCategoryRecommendation | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("id", rec_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def find_existing(
        self, raw_description: str
    ) -> SystemCategoryRecommendation | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("raw_description", raw_description)
            .eq("status", "pending")
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def create(self, data: dict[str, Any]) -> SystemCategoryRecommendation:
        response = self._db.client.table(TABLE).insert(data).execute()
        return self._to_model(response.data[0])

    def update(
        self, rec_id: str, data: dict[str, Any]
    ) -> SystemCategoryRecommendation:
        response = (
            self._db.client.table(TABLE).update(data).eq("id", rec_id).execute()
        )
        return self._to_model(response.data[0])

    @staticmethod
    def _to_model(row: dict[str, Any]) -> SystemCategoryRecommendation:
        return SystemCategoryRecommendation(
            id=row["id"],
            raw_description=row["raw_description"],
            vendor_name_pattern=row.get("vendor_name_pattern"),
            suggested_category_code=row.get("suggested_category_code"),
            org_count=row.get("org_count", 1),
            total_occurrences=row.get("total_occurrences", 1),
            status=row.get("status", "pending"),
            promoted_to_id=row.get("promoted_to_id"),
            reviewed_by=row.get("reviewed_by"),
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )
