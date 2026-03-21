"""Repository for org_canonical_fields table (org-scoped)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager
from shared.models import OrgCanonicalField

TABLE = "org_canonical_fields"


class OrgCanonicalFieldRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_active(self, org_id: str) -> list[OrgCanonicalField]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("is_active", True)
            .order("section_type")
            .order("sort_order")
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def list_all(self, org_id: str) -> list[OrgCanonicalField]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .order("section_type")
            .order("sort_order")
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def get_by_id(self, org_id: str, field_id: str) -> OrgCanonicalField | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("id", field_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def find_by_key(
        self, org_id: str, section_type: str, field_key: str
    ) -> OrgCanonicalField | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("section_type", section_type)
            .ilike("field_key", field_key)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def create(self, data: dict[str, Any]) -> OrgCanonicalField:
        response = self._db.client.table(TABLE).insert(data).execute()
        return self._to_model(response.data[0])

    def update(
        self, org_id: str, field_id: str, data: dict[str, Any]
    ) -> OrgCanonicalField:
        response = (
            self._db.client.table(TABLE)
            .update(data)
            .eq("org_id", org_id)
            .eq("id", field_id)
            .execute()
        )
        return self._to_model(response.data[0])

    def delete(self, org_id: str, field_id: str) -> None:
        self._db.client.table(TABLE).delete().eq("org_id", org_id).eq(
            "id", field_id
        ).execute()

    @staticmethod
    def _to_model(row: dict[str, Any]) -> OrgCanonicalField:
        return OrgCanonicalField(
            id=row["id"],
            org_id=row["org_id"],
            section_type=row["section_type"],
            field_key=row["field_key"],
            display_name=row["display_name"],
            value_type_id=row["value_type_id"],
            source_system_field_id=row.get("source_system_field_id"),
            type_metadata=row.get("type_metadata") or {},
            is_required=row.get("is_required", False),
            show_in_review=row.get("show_in_review", True),
            show_in_export=row.get("show_in_export", True),
            sort_order=row.get("sort_order", 0),
            is_active=row.get("is_active", True),
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )
