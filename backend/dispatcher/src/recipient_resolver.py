"""Recipient resolution — determines who should receive a notification.

Queries the users/platform_admins tables based on event type, notification policy,
and workspace type.
"""

from __future__ import annotations

import logging
from typing import Any

from notifications.types import NotificationPolicy
from shared.db import SupabaseClientManager

from src.models import AdminRecipientInfo, RecipientInfo

logger = logging.getLogger(__name__)


class RecipientResolver:
    """Resolves notification recipients from an activity event."""

    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def resolve(self, event: dict[str, Any]) -> list[RecipientInfo]:
        """Resolve org-level recipients for an activity event.

        Returns an empty list for platform_admins policy (use resolve_admins instead).
        """
        policy = event["notification_policy"]
        org_id = event.get("org_id")

        if policy == NotificationPolicy.none:
            return []

        if policy == NotificationPolicy.platform_admins or not org_id:
            return []

        if policy == NotificationPolicy.actor_only:
            return self._resolve_actor_only(event)

        if policy == NotificationPolicy.uploader_or_managers:
            return self._resolve_uploader_or_managers(event)

        if policy == NotificationPolicy.owners_only:
            return self._resolve_owners(org_id)

        if policy == NotificationPolicy.owners_and_affected:
            return self._resolve_owners_and_affected(event, org_id)

        if policy == NotificationPolicy.standard:
            return self._resolve_all_active(org_id)

        logger.warning("Unknown notification policy: %s", policy)
        return []

    def resolve_admins(self, event: dict[str, Any]) -> list[AdminRecipientInfo]:
        """Resolve platform admin recipients for platform-level events."""
        policy = event["notification_policy"]
        if policy != NotificationPolicy.platform_admins:
            return []

        response = (
            self._db.client.table("platform_admins")
            .select("id, email, display_name")
            .eq("is_active", True)
            .execute()
        )
        rows: list[dict[str, Any]] = response.data or []
        return [
            AdminRecipientInfo(
                admin_id=row["id"],
                email=row["email"],
                display_name=row.get("display_name"),
            )
            for row in rows
        ]

    # -- Private resolution strategies --

    def _resolve_actor_only(self, event: dict[str, Any]) -> list[RecipientInfo]:
        """Notify only the actor who triggered the event."""
        actor_id = event.get("actor_user_id")
        if not actor_id:
            return []
        return self._get_users_by_ids([actor_id])

    def _resolve_uploader_or_managers(self, event: dict[str, Any]) -> list[RecipientInfo]:
        """Notify the uploader if known, otherwise admins + managers."""
        org_id = event["org_id"]
        payload = event.get("payload") or {}
        uploaded_by = payload.get("uploaded_by_user_id")

        if uploaded_by:
            users = self._get_users_by_ids([uploaded_by])
            if users:
                return users

        # Fallback to admins + managers
        return self._resolve_managers_and_admins(org_id)

    def _resolve_owners(self, org_id: str) -> list[RecipientInfo]:
        """Notify org admins only."""
        return self._get_org_users_by_role(org_id, ["admin"])

    def _resolve_owners_and_affected(
        self, event: dict[str, Any], org_id: str
    ) -> list[RecipientInfo]:
        """Notify org admins + the affected user (e.g. role change target)."""
        admins = self._get_org_users_by_role(org_id, ["admin"])
        admin_ids = {u.user_id for u in admins}

        payload = event.get("payload") or {}
        affected_id = payload.get("affected_user_id")
        if affected_id and affected_id not in admin_ids:
            affected = self._get_users_by_ids([affected_id])
            admins.extend(affected)

        return admins

    def _resolve_managers_and_admins(self, org_id: str) -> list[RecipientInfo]:
        """Get admins + managers for an org."""
        return self._get_org_users_by_role(org_id, ["admin", "manager"])

    def _resolve_all_active(self, org_id: str) -> list[RecipientInfo]:
        """Get all active users in an org."""
        response = (
            self._db.client.table("users")
            .select("id, external_id, email, display_name, role")
            .eq("org_id", org_id)
            .eq("is_active", True)
            .execute()
        )
        return [self._row_to_recipient(row) for row in (response.data or [])]

    # -- Helpers --

    def _get_users_by_ids(self, user_ids: list[str]) -> list[RecipientInfo]:
        response = (
            self._db.client.table("users")
            .select("id, external_id, email, display_name, role")
            .in_("id", user_ids)
            .eq("is_active", True)
            .execute()
        )
        return [self._row_to_recipient(row) for row in (response.data or [])]

    def _get_org_users_by_role(
        self, org_id: str, roles: list[str]
    ) -> list[RecipientInfo]:
        response = (
            self._db.client.table("users")
            .select("id, external_id, email, display_name, role")
            .eq("org_id", org_id)
            .eq("is_active", True)
            .in_("role", roles)
            .execute()
        )
        return [self._row_to_recipient(row) for row in (response.data or [])]

    @staticmethod
    def _row_to_recipient(row: dict[str, Any]) -> RecipientInfo:
        return RecipientInfo(
            user_id=row["id"],
            external_id=row["external_id"],
            email=row["email"],
            display_name=row.get("display_name"),
            role=row.get("role", "staff"),
        )
