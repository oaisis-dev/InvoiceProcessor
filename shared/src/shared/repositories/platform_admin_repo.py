"""Repository for platform_admins table (admin panel CRUD)."""

from __future__ import annotations

import logging
from typing import Any

from shared.db import SupabaseClientManager

logger = logging.getLogger(__name__)

TABLE = "platform_admins"


class PlatformAdminRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_all(self) -> list[dict[str, Any]]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .order("created_at", desc=False)
            .execute()
        )
        return response.data or []

    def get_by_email(self, email: str) -> dict[str, Any] | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("email", email)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return response.data  # type: ignore[return-value]

    def get_by_id(self, admin_id: str) -> dict[str, Any] | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("id", admin_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return response.data  # type: ignore[return-value]

    def create(self, data: dict[str, Any]) -> dict[str, Any]:
        response = (
            self._db.client.table(TABLE)
            .insert(data)
            .execute()
        )
        rows: list[dict[str, Any]] = response.data or []
        if not rows:
            raise RuntimeError("Failed to create platform admin")
        logger.info("Created platform admin: %s", data.get("email"))
        return rows[0]

    def update(self, admin_id: str, data: dict[str, Any]) -> dict[str, Any]:
        response = (
            self._db.client.table(TABLE)
            .update(data)
            .eq("id", admin_id)
            .execute()
        )
        rows: list[dict[str, Any]] = response.data or []
        if not rows:
            raise RuntimeError(f"Platform admin not found: {admin_id}")
        logger.info("Updated platform admin: %s", admin_id)
        return rows[0]

    def delete(self, admin_id: str) -> None:
        self._db.client.table(TABLE).delete().eq("id", admin_id).execute()
        logger.info("Deleted platform admin: %s", admin_id)
