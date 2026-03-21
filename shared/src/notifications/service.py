"""Notification service — centralizes activity event creation and dispatch.

Used by backend-api routes and workers to create activity events.
After creating an event, publishes the event ID to Pub/Sub for async dispatch.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from notifications.publisher import NoOpNotificationPublisher, NotificationPublisherPort
from notifications.repositories.activity_event_repo import ActivityEventRepository
from notifications.repositories.admin_notification_repo import AdminNotificationRepository
from notifications.repositories.notification_preference_repo import (
    NotificationPreferenceRepository,
)
from notifications.repositories.user_notification_repo import UserNotificationRepository
from notifications.types import ActivityEventInput

logger = logging.getLogger(__name__)


class NotificationService:
    """Facade for notification operations."""

    def __init__(
        self,
        activity_event_repo: ActivityEventRepository,
        user_notification_repo: UserNotificationRepository,
        notification_preference_repo: NotificationPreferenceRepository,
        admin_notification_repo: AdminNotificationRepository,
        publisher: NotificationPublisherPort | None = None,
    ) -> None:
        self._events = activity_event_repo
        self._notifications = user_notification_repo
        self._preferences = notification_preference_repo
        self._admin_notifications = admin_notification_repo
        self._publisher: NotificationPublisherPort = publisher or NoOpNotificationPublisher()

    # -- Activity Events --

    def append_activity_event(self, event: ActivityEventInput) -> str | None:
        """Create an activity event and publish for async dispatch.

        Returns the event ID, or None if deduplicated.
        """
        event_id = self._events.append(
            org_id=event.org_id,
            actor_user_id=event.actor_user_id,
            event_type=event.event_type,
            category=event.category,
            severity=event.severity,
            resource_type=event.resource_type,
            resource_id=event.resource_id,
            notification_policy=event.notification_policy,
            payload=event.payload,
            dedupe_key=event.dedupe_key,
        )
        if event_id:
            logger.info("Activity event created: %s (%s)", event_id, event.event_type)
            # Fire-and-forget publish — dispatch failure doesn't block event creation.
            # Reconciler will pick up any missed events.
            try:
                asyncio.get_event_loop().create_task(self._publisher.publish(event_id))
            except RuntimeError:
                # No event loop running (sync context) — skip async publish.
                # Reconciler will handle dispatch.
                logger.debug("No event loop — skipping async publish for %s", event_id)
        return event_id

    def list_events_for_resource(
        self,
        org_id: str,
        resource_type: str,
        resource_id: str,
        *,
        limit: int = 50,
    ) -> list[dict[str, Any]]:
        """List activity events for a specific resource (e.g. invoice history)."""
        return self._events.list_for_resource(
            org_id, resource_type, resource_id, limit=limit
        )

    # -- User Notifications --

    def list_notifications(
        self,
        user_id: str,
        *,
        category: str | None = None,
        unread_only: bool = False,
        cursor: str | None = None,
        limit: int = 20,
    ) -> list[dict[str, Any]]:
        return self._notifications.list_for_user(
            user_id, category=category, unread_only=unread_only, cursor=cursor, limit=limit
        )

    def unread_count(self, user_id: str) -> int:
        return self._notifications.unread_count(user_id)

    def mark_read(self, user_id: str, notification_ids: list[str]) -> None:
        self._notifications.mark_read(user_id, notification_ids)

    def mark_all_read(self, user_id: str) -> None:
        self._notifications.mark_all_read(user_id)

    def dismiss(self, user_id: str, notification_ids: list[str]) -> None:
        self._notifications.dismiss(user_id, notification_ids)

    # -- Preferences --

    def get_preferences(self, user_id: str, org_id: str) -> list[dict[str, Any]]:
        return self._preferences.get_for_user(user_id, org_id)

    def upsert_preference(
        self,
        user_id: str,
        org_id: str,
        category: str,
        *,
        in_app_enabled: bool | None = None,
        email_enabled: bool | None = None,
        minimum_severity: str | None = None,
    ) -> dict[str, Any]:
        return self._preferences.upsert(
            user_id, org_id, category,
            in_app_enabled=in_app_enabled,
            email_enabled=email_enabled,
            minimum_severity=minimum_severity,
        )

    # -- Admin Notifications --

    def list_admin_notifications(
        self,
        admin_id: str,
        *,
        category: str | None = None,
        unread_only: bool = False,
        cursor: str | None = None,
        limit: int = 20,
    ) -> list[dict[str, Any]]:
        return self._admin_notifications.list_for_admin(
            admin_id, category=category, unread_only=unread_only, cursor=cursor, limit=limit
        )

    def admin_unread_count(self, admin_id: str) -> int:
        return self._admin_notifications.unread_count(admin_id)

    def admin_mark_read(self, admin_id: str, notification_ids: list[str]) -> None:
        self._admin_notifications.mark_read(admin_id, notification_ids)

    def admin_mark_all_read(self, admin_id: str) -> None:
        self._admin_notifications.mark_all_read(admin_id)

    def admin_dismiss(self, admin_id: str, notification_ids: list[str]) -> None:
        self._admin_notifications.dismiss(admin_id, notification_ids)
