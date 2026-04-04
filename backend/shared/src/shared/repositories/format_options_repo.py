"""Repository for format_options table (shared, no org scope)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager
from shared.models import FormatOption

TABLE = "format_options"


class FormatOptionsRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_by_setting_key(self, setting_key: str) -> list[FormatOption]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("setting_key", setting_key)
            .eq("is_active", True)
            .order("sort_order")
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def list_all_active(self) -> list[FormatOption]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("is_active", True)
            .order("setting_key")
            .order("sort_order")
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def get_defaults(self) -> dict[str, str]:
        """Return system defaults as {setting_key: option_value} from rows with is_default=True."""
        response = (
            self._db.client.table(TABLE)
            .select("setting_key, option_value")
            .eq("is_default", True)
            .eq("is_active", True)
            .execute()
        )
        rows: list[dict[str, Any]] = response.data or []  # type: ignore[assignment]
        return {row["setting_key"]: row["option_value"] for row in rows}

    @staticmethod
    def _to_model(row: dict[str, Any]) -> FormatOption:
        return FormatOption(
            id=row["id"],
            setting_key=row["setting_key"],
            option_value=row["option_value"],
            display_label=row["display_label"],
            region_hint=row.get("region_hint"),
            sort_order=row.get("sort_order", 0),
            is_active=row.get("is_active", True),
            is_default=row.get("is_default", False),
            created_at=row.get("created_at"),
        )
