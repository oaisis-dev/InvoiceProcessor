"""Cooldown rules — suppress duplicate notifications for noisy events.

Prevents notification storms by enforcing per-resource time windows.
If a matching event was dispatched within the cooldown period, the new
event is skipped (marked as 'skipped').
"""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

from shared.db import SupabaseClientManager

from notifications.types import ActivityEventType

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Cooldown rules: event_type → minimum interval between notifications
# for the same (resource_type, resource_id).
# ---------------------------------------------------------------------------
_COOLDOWN_RULES: dict[str, timedelta] = {
    ActivityEventType.invoice_processing_failed: timedelta(minutes=5),
    ActivityEventType.invoice_needs_attention: timedelta(minutes=5),
    ActivityEventType.email_inbox_auto_paused: timedelta(minutes=30),
}


class CooldownChecker:
    """Checks whether an event should be suppressed based on cooldown rules."""

    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def should_suppress(self, event: dict[str, Any]) -> bool:
        """Return True if this event should be suppressed due to cooldown.

        Checks if a dispatched event with the same event_type and resource_id
        exists within the cooldown window.
        """
        event_type = event.get("event_type", "")
        cooldown = _COOLDOWN_RULES.get(event_type)
        if cooldown is None:
            return False

        resource_type = event.get("resource_type")
        resource_id = event.get("resource_id")
        if not resource_type or not resource_id:
            return False

        event_id = event.get("id", "")

        # Check for a recently dispatched event of the same type for the same resource
        cooldown_minutes = int(cooldown.total_seconds() / 60)
        try:
            response = (
                self._db.client.table("activity_events")
                .select("id")
                .eq("event_type", event_type)
                .eq("resource_type", resource_type)
                .eq("resource_id", resource_id)
                .eq("notification_status", "dispatched")
                .neq("id", event_id)
                .gte(
                    "processed_at",
                    f"now() - interval '{cooldown_minutes} minutes'",
                )
                .limit(1)
                .execute()
            )
            rows: list[dict[str, Any]] = response.data or []
            if rows:
                logger.info(
                    "Cooldown suppressed event %s (%s) for resource %s/%s "
                    "(recent dispatch within %s)",
                    event_id, event_type, resource_type, resource_id, cooldown,
                )
                return True
        except Exception as exc:
            # If cooldown check fails, don't suppress — better to send a duplicate
            # than miss a notification
            logger.warning("Cooldown check failed for %s: %s", event_id, exc)

        return False
