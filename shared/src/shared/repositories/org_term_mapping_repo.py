"""Repository for org_term_mappings table (org-scoped)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager
from shared.models import OrgTermMapping

TABLE = "org_term_mappings"


class OrgTermMappingRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_active(self, org_id: str) -> list[OrgTermMapping]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("is_active", True)
            .order("priority", desc=True)
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def list_all(self, org_id: str) -> list[OrgTermMapping]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .order("priority", desc=True)
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def get_by_id(self, org_id: str, mapping_id: str) -> OrgTermMapping | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("id", mapping_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def create(self, data: dict[str, Any]) -> OrgTermMapping:
        response = self._db.client.table(TABLE).insert(data).execute()
        return self._to_model(response.data[0])

    def update(
        self, org_id: str, mapping_id: str, data: dict[str, Any]
    ) -> OrgTermMapping:
        response = (
            self._db.client.table(TABLE)
            .update(data)
            .eq("org_id", org_id)
            .eq("id", mapping_id)
            .execute()
        )
        return self._to_model(response.data[0])

    def delete(self, org_id: str, mapping_id: str) -> None:
        self._db.client.table(TABLE).delete().eq("org_id", org_id).eq(
            "id", mapping_id
        ).execute()

    @staticmethod
    def _to_model(row: dict[str, Any]) -> OrgTermMapping:
        return OrgTermMapping(
            id=row["id"],
            org_id=row["org_id"],
            canonical_field_id=row["canonical_field_id"],
            section_type=row["section_type"],
            match_mode=row.get("match_mode", "exact"),
            match_value=row.get("match_value", ""),
            source_system_mapping_id=row.get("source_system_mapping_id"),
            vendor_name_pattern=row.get("vendor_name_pattern"),
            priority=row.get("priority", 0),
            is_active=row.get("is_active", True),
            is_ignored=row.get("is_ignored", False),
            cast_options=row.get("cast_options") or {},
            source=row.get("source", "admin"),
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )
