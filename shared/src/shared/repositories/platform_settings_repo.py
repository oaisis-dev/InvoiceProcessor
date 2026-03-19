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
