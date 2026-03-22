"""Repository for platform_settings table (admin panel read)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager


class PlatformSettingsRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_all(self) -> list[dict[str, Any]]:
        response = (
            self._db.client.table("platform_settings")
            .select("*")
            .order("key", desc=False)
            .execute()
        )
        return response.data or []

    def get_by_key(self, key: str) -> dict[str, Any] | None:
        response = (
            self._db.client.table("platform_settings")
            .select("*")
            .eq("key", key)
            .maybe_single()
            .execute()
        )
        result: dict[str, Any] | None = response.data  # type: ignore[assignment]
        return result

    def upsert(self, key: str, value: Any, updated_by: str | None = None) -> None:
        data: dict[str, Any] = {"key": key, "value": value}
        if updated_by:
            data["updated_by"] = updated_by
        self._db.client.table("platform_settings").upsert(data).execute()
