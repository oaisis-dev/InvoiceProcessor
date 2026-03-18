"""Repository for system_term_mappings table (system, no org scope)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager
from shared.models import SystemTermMapping

TABLE = "system_term_mappings"


class SystemTermMappingRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_active(self) -> list[SystemTermMapping]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("is_active", True)
            .order("priority", desc=True)
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def get_by_id(self, mapping_id: str) -> SystemTermMapping | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("id", mapping_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def create(self, data: dict[str, Any]) -> SystemTermMapping:
        response = self._db.client.table(TABLE).insert(data).execute()
        return self._to_model(response.data[0])

    def update(self, mapping_id: str, data: dict[str, Any]) -> SystemTermMapping:
        response = (
            self._db.client.table(TABLE).update(data).eq("id", mapping_id).execute()
        )
        return self._to_model(response.data[0])

    @staticmethod
    def _to_model(row: dict[str, Any]) -> SystemTermMapping:
        return SystemTermMapping(
            id=row["id"],
            canonical_field_id=row["canonical_field_id"],
            section_type=row["section_type"],
            match_mode=row.get("match_mode", "exact"),
            match_value=row.get("match_value", ""),
            vendor_name_pattern=row.get("vendor_name_pattern"),
            priority=row.get("priority", 0),
            is_active=row.get("is_active", True),
            is_ignored=row.get("is_ignored", False),
            cast_options=row.get("cast_options") or {},
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )
