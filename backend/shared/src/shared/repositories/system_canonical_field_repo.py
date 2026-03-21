"""Repository for system_canonical_fields table (system, no org scope)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager
from shared.models import SystemCanonicalField

TABLE = "system_canonical_fields"


class SystemCanonicalFieldRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_active(self) -> list[SystemCanonicalField]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("is_active", True)
            .order("section_type")
            .order("sort_order")
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def list_by_section(self, section_type: str) -> list[SystemCanonicalField]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("section_type", section_type)
            .eq("is_active", True)
            .order("sort_order")
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def get_by_id(self, field_id: str) -> SystemCanonicalField | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("id", field_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def create(self, data: dict[str, Any]) -> SystemCanonicalField:
        response = self._db.client.table(TABLE).insert(data).execute()
        return self._to_model(response.data[0])

    def update(self, field_id: str, data: dict[str, Any]) -> SystemCanonicalField:
        response = (
            self._db.client.table(TABLE).update(data).eq("id", field_id).execute()
        )
        return self._to_model(response.data[0])

    @staticmethod
    def _to_model(row: dict[str, Any]) -> SystemCanonicalField:
        return SystemCanonicalField(
            id=row["id"],
            section_type=row["section_type"],
            field_key=row["field_key"],
            display_name=row["display_name"],
            value_type_id=row["value_type_id"],
            type_metadata=row.get("type_metadata") or {},
            is_required=row.get("is_required", False),
            show_in_review=row.get("show_in_review", True),
            show_in_export=row.get("show_in_export", True),
            sort_order=row.get("sort_order", 0),
            is_active=row.get("is_active", True),
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )
