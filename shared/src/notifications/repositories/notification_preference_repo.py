"""Repository for notification_preferences table."""

from __future__ import annotations

import logging
from typing import Any

from shared.db import SupabaseClientManager

logger = logging.getLogger(__name__)

TABLE = "notification_preferences"


class NotificationPreferenceRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def get_for_user(self, user_id: str, org_id: str) -> list[dict[str, Any]]:
        """Get all notification preferences for a user in an org."""
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("user_id", user_id)
            .eq("org_id", org_id)
            .execute()
        )
        return response.data or []  # type: ignore[return-value]

    def upsert(
        self,
        user_id: str,
        org_id: str,
        category: str,
        *,
        in_app_enabled: bool | None = None,
        email_enabled: bool | None = None,
        minimum_severity: str | None = None,
    ) -> dict[str, Any]:
        """Create or update a preference row."""
        row: dict[str, Any] = {
            "user_id": user_id,
            "org_id": org_id,
            "category": category,
        }
        if in_app_enabled is not None:
            row["in_app_enabled"] = in_app_enabled
        if email_enabled is not None:
            row["email_enabled"] = email_enabled
        if minimum_severity is not None:
            row["minimum_severity"] = minimum_severity

        response = (
            self._db.client.table(TABLE)
            .upsert(row, on_conflict="user_id,org_id,category")
            .execute()
        )
        data: list[dict[str, Any]] = response.data or []
        return data[0] if data else row
