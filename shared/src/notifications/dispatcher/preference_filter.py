"""Preference filtering — filters recipients by their notification preferences.

Checks in_app_enabled, email_enabled, and minimum_severity per category.
"""

from __future__ import annotations

import logging
from typing import Any

from shared.db import SupabaseClientManager

from notifications.dispatcher.models import RecipientInfo
from notifications.types import NotificationSeverity

logger = logging.getLogger(__name__)

# Severity ordering for comparisons
_SEVERITY_ORDER: dict[str, int] = {
    NotificationSeverity.info: 0,
    NotificationSeverity.warning: 1,
    NotificationSeverity.critical: 2,
}


class PreferenceFilter:
    """Filters recipients based on their notification preferences."""

    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def filter_for_inapp(
        self,
        recipients: list[RecipientInfo],
        org_id: str,
        category: str,
        severity: str,
    ) -> list[RecipientInfo]:
        """Filter recipients who have in-app notifications enabled for this category."""
        if not recipients:
            return []

        prefs = self._load_preferences(
            [r.user_id for r in recipients], org_id, category
        )

        result = []
        for recipient in recipients:
            pref = prefs.get(recipient.user_id)
            if pref is None:
                # No preference row → defaults apply (in_app_enabled=True, min_severity=info)
                result.append(recipient)
                continue

            if not pref.get("in_app_enabled", True):
                continue

            min_sev = pref.get("minimum_severity", "info")
            if not self._meets_severity(severity, min_sev):
                continue

            result.append(recipient)

        filtered = len(recipients) - len(result)
        if filtered > 0:
            logger.debug(
                "Filtered %d/%d recipients for in-app (%s/%s)",
                filtered, len(recipients), category, severity,
            )
        return result

    def filter_for_email(
        self,
        recipients: list[RecipientInfo],
        org_id: str,
        category: str,
        severity: str,
    ) -> list[RecipientInfo]:
        """Filter recipients who have email notifications enabled for this category."""
        if not recipients:
            return []

        prefs = self._load_preferences(
            [r.user_id for r in recipients], org_id, category
        )

        result = []
        for recipient in recipients:
            pref = prefs.get(recipient.user_id)
            if pref is None:
                # Default: email_enabled=True
                result.append(recipient)
                continue

            if not pref.get("email_enabled", True):
                continue

            min_sev = pref.get("minimum_severity", "info")
            if not self._meets_severity(severity, min_sev):
                continue

            result.append(recipient)

        return result

    def _load_preferences(
        self, user_ids: list[str], org_id: str, category: str
    ) -> dict[str, dict[str, Any]]:
        """Load preferences for multiple users, keyed by user_id."""
        response = (
            self._db.client.table("notification_preferences")
            .select("user_id, in_app_enabled, email_enabled, minimum_severity")
            .eq("org_id", org_id)
            .eq("category", category)
            .in_("user_id", user_ids)
            .execute()
        )
        rows: list[dict[str, Any]] = response.data or []
        return {row["user_id"]: row for row in rows}

    @staticmethod
    def _meets_severity(event_severity: str, minimum: str) -> bool:
        """Check if event severity meets the minimum threshold."""
        event_level = _SEVERITY_ORDER.get(event_severity, 0)
        min_level = _SEVERITY_ORDER.get(minimum, 0)
        return event_level >= min_level
