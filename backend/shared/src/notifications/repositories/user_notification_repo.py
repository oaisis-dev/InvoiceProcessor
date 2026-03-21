"""Repository for user_notifications table."""

from __future__ import annotations

import logging
from typing import Any

from shared.db import SupabaseClientManager

logger = logging.getLogger(__name__)

TABLE = "user_notifications"


class UserNotificationRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def insert_batch(self, rows: list[dict[str, Any]]) -> None:
        """Batch-insert notification rows (ON CONFLICT DO NOTHING via unique index)."""
        if not rows:
            return
        self._db.client.table(TABLE).upsert(
            rows, on_conflict="activity_event_id,recipient_user_id", ignore_duplicates=True
        ).execute()

    def get_by_id(self, notification_id: str) -> dict[str, Any] | None:
        """Fetch a single notification by ID."""
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("id", notification_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return response.data  # type: ignore[return-value]

    def find_id_by_event_and_user(
        self, event_id: str, user_id: str
    ) -> str | None:
        """Find the notification ID for a given event + user pair."""
        response = (
            self._db.client.table(TABLE)
            .select("id")
            .eq("activity_event_id", event_id)
            .eq("recipient_user_id", user_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return response.data.get("id")  # type: ignore[union-attr]

    def list_for_user(
        self,
        user_id: str,
        *,
        category: str | None = None,
        unread_only: bool = False,
        cursor: str | None = None,
        limit: int = 20,
    ) -> list[dict[str, Any]]:
        """Paginated list of notifications for a user (excluding dismissed)."""
        query = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("recipient_user_id", user_id)
            .is_("dismissed_at", "null")
            .order("created_at", desc=True)
            .limit(limit)
        )
        if category:
            query = query.eq("category", category)
        if unread_only:
            query = query.eq("is_unread", True)
        if cursor:
            query = query.lt("created_at", cursor)

        response = query.execute()
        return response.data or []  # type: ignore[return-value]

    def unread_count(self, user_id: str) -> int:
        """Count unread, non-dismissed notifications for a user."""
        response = (
            self._db.client.table(TABLE)
            .select("id", count="exact")  # type: ignore[arg-type]
            .eq("recipient_user_id", user_id)
            .eq("is_unread", True)
            .is_("dismissed_at", "null")
            .execute()
        )
        return response.count or 0

    def mark_read(self, user_id: str, notification_ids: list[str]) -> None:
        """Mark specific notifications as read."""
        if not notification_ids:
            return
        self._db.client.table(TABLE).update(
            {"is_unread": False, "read_at": "now()"}
        ).eq("recipient_user_id", user_id).in_("id", notification_ids).execute()

    def mark_all_read(self, user_id: str) -> None:
        """Mark all unread notifications as read for a user."""
        self._db.client.table(TABLE).update(
            {"is_unread": False, "read_at": "now()"}
        ).eq("recipient_user_id", user_id).eq("is_unread", True).execute()

    def dismiss(self, user_id: str, notification_ids: list[str]) -> None:
        """Dismiss specific notifications (soft delete)."""
        if not notification_ids:
            return
        self._db.client.table(TABLE).update(
            {"dismissed_at": "now()"}
        ).eq("recipient_user_id", user_id).in_("id", notification_ids).execute()
