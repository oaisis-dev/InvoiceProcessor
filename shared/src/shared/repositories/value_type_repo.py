"""Repository for canonical_value_types table (shared, no org scope)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager
from shared.models import CanonicalValueType

TABLE = "canonical_value_types"


class ValueTypeRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_active(self) -> list[CanonicalValueType]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("is_active", True)
            .order("code")
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def get_by_id(self, type_id: str) -> CanonicalValueType | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("id", type_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def get_by_code(self, code: str) -> CanonicalValueType | None:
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

    @staticmethod
    def _to_model(row: dict[str, Any]) -> CanonicalValueType:
        return CanonicalValueType(
            id=row["id"],
            code=row["code"],
            display_name=row["display_name"],
            base_kind=row["base_kind"],
            parse_hint=row.get("parse_hint") or {},
            display_format=row.get("display_format") or {},
            validation_rules=row.get("validation_rules") or {},
            input_widget=row.get("input_widget", "text"),
            is_active=row.get("is_active", True),
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )
