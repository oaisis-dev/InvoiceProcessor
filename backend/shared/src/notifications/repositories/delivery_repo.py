"""Repository for notification_deliveries table — tracks email delivery status."""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from shared.db import SupabaseClientManager

logger = logging.getLogger(__name__)

TABLE = "notification_deliveries"


class DeliveryRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def insert(
        self,
        *,
        user_notification_id: str | None = None,
        admin_notification_id: str | None = None,
        channel: str = "email",
        provider: str,
        status: str = "pending",
    ) -> str:
        """Insert a delivery record. Returns the delivery ID."""
        row: dict[str, Any] = {
            "channel": channel,
            "provider": provider,
            "status": status,
        }
        if user_notification_id:
            row["user_notification_id"] = user_notification_id
        if admin_notification_id:
            row["admin_notification_id"] = admin_notification_id

        response = self._db.client.table(TABLE).insert(row).execute()
        data: list[dict[str, Any]] = response.data or []
        return data[0]["id"]  # type: ignore[return-value]

    def mark_sent(
        self, delivery_id: str, provider_message_id: str | None
    ) -> None:
        """Mark delivery as sent with provider message ID."""
        self._db.client.table(TABLE).update(
            {
                "status": "sent",
                "provider_message_id": provider_message_id,
                "sent_at": "now()",
            }
        ).eq("id", delivery_id).execute()

    def mark_failed(self, delivery_id: str, error_message: str) -> None:
        """Mark delivery as failed and increment retry count."""
        # Use RPC to atomically increment retry_count
        self._db.client.table(TABLE).update(
            {
                "status": "failed",
                "error_message": error_message[:500],
            }
        ).eq("id", delivery_id).execute()

        # Increment retry_count separately
        self._db.client.rpc(
            "increment_delivery_retry_count",
            {"p_delivery_id": delivery_id},
        ).execute()

    def list_retriable(
        self, *, max_retries: int = 3, max_age_hours: int = 1, limit: int = 50
    ) -> list[dict[str, Any]]:
        """Find failed deliveries eligible for retry.

        Returns deliveries with status='failed', retry_count < max_retries,
        and created within the last max_age_hours.
        """
        response = (
            self._db.client.table(TABLE)
            .select(
                "id, user_notification_id, admin_notification_id, "
                "channel, provider, retry_count"
            )
            .eq("status", "failed")
            .lt("retry_count", max_retries)
            .gte(
                "created_at",
                (datetime.now(UTC) - timedelta(hours=max_age_hours)).isoformat(),
            )
            .order("created_at")
            .limit(limit)
            .execute()
        )
        return response.data or []  # type: ignore[return-value]

    def reset_for_retry(self, delivery_id: str) -> None:
        """Reset a failed delivery to pending for retry."""
        self._db.client.table(TABLE).update(
            {"status": "pending", "error_message": None}
        ).eq("id", delivery_id).execute()
