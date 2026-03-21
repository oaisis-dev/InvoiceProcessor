"""Repository for activity_events table."""

from __future__ import annotations

import logging
from typing import Any

from shared.db import SupabaseClientManager

logger = logging.getLogger(__name__)

TABLE = "activity_events"


class ActivityEventRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def append(
        self,
        *,
        org_id: str | None,
        actor_user_id: str | None,
        event_type: str,
        category: str,
        severity: str,
        resource_type: str | None,
        resource_id: str | None,
        notification_policy: str,
        payload: dict[str, Any] | None = None,
        dedupe_key: str | None = None,
    ) -> str | None:
        """Insert an activity event via the RPC function (idempotent).

        Returns the new event ID, or None if deduplicated.
        """
        result = self._db.client.rpc(
            "append_activity_event",
            {
                "p_org_id": org_id,
                "p_actor_user_id": actor_user_id,
                "p_event_type": event_type,
                "p_category": category,
                "p_severity": severity,
                "p_resource_type": resource_type,
                "p_resource_id": resource_id,
                "p_notification_policy": notification_policy,
                "p_payload": payload or {},
                "p_dedupe_key": dedupe_key,
            },
        ).execute()
        event_id: str | None = result.data  # type: ignore[assignment]
        return event_id

    def get_by_id(self, event_id: str) -> dict[str, Any] | None:
        """Fetch a single activity event by ID."""
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("id", event_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return response.data  # type: ignore[return-value]

    def claim_pending(self, event_id: str) -> bool:
        """CAS: set notification_status from 'pending' to 'processing'.

        Returns True if the claim succeeded (we own the event).
        """
        response = (
            self._db.client.table(TABLE)
            .update({"notification_status": "processing"})
            .eq("id", event_id)
            .eq("notification_status", "pending")
            .execute()
        )
        rows: list[dict[str, Any]] = response.data or []
        return len(rows) > 0

    def mark_dispatched(self, event_id: str) -> None:
        """Mark an event as dispatched after notifications have been created."""
        self._db.client.table(TABLE).update(
            {"notification_status": "dispatched", "processed_at": "now()"}
        ).eq("id", event_id).execute()

    def mark_skipped(self, event_id: str) -> None:
        """Mark an event as skipped (e.g. cooldown suppressed)."""
        self._db.client.table(TABLE).update(
            {"notification_status": "skipped", "processed_at": "now()"}
        ).eq("id", event_id).execute()

    def mark_failed(self, event_id: str, error: str) -> None:
        """Mark an event as failed with an error message."""
        self._db.client.table(TABLE).update(
            {"notification_status": "failed", "last_error": error, "processed_at": "now()"}
        ).eq("id", event_id).execute()

    def list_stale(self, *, older_than_minutes: int = 2) -> list[dict[str, Any]]:
        """Find pending/processing events older than the given threshold."""
        response = (
            self._db.client.rpc(
                "list_stale_activity_events",
                {"p_older_than_minutes": older_than_minutes},
            ).execute()
        )
        return response.data or []  # type: ignore[return-value]

    def list_for_resource(
        self,
        org_id: str,
        resource_type: str,
        resource_id: str,
        *,
        limit: int = 50,
    ) -> list[dict[str, Any]]:
        """List activity events for a specific resource (e.g. invoice history)."""
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("resource_type", resource_type)
            .eq("resource_id", resource_id)
            .order("created_at", desc=True)
            .limit(limit)
            .execute()
        )
        return response.data or []  # type: ignore[return-value]
