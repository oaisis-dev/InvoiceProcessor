"""Repository for contact_requests table (admin panel)."""

from __future__ import annotations

import logging
from typing import Any

from shared.db import SupabaseClientManager

logger = logging.getLogger(__name__)


class ContactRequestRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def create(
        self,
        name: str,
        email: str,
        message: str | None,
        business_name: str | None,
        demo_requested: bool,
    ) -> dict[str, Any]:
        data: dict[str, Any] = {
            "name": name,
            "email": email,
            "message": message,
            "business_name": business_name,
            "demo_requested": demo_requested,
            "status": "pending",
        }
        response = self._db.client.table("contact_requests").insert(data).execute()
        result: dict[str, Any] = response.data[0]  # type: ignore[assignment]
        logger.info("Contact request created: %s", result.get("id"))
        return result

    def list_all(self) -> list[dict[str, Any]]:
        response = (
            self._db.client.table("contact_requests")
            .select("*")
            .order("created_at", desc=True)
            .execute()
        )
        return response.data or []

    def update_status(
        self, request_id: str, status: str, responded_by: str | None = None
    ) -> None:
        data: dict[str, Any] = {"status": status}
        if responded_by:
            data["responded_by"] = responded_by
        self._db.client.table("contact_requests").update(data).eq(
            "id", request_id
        ).execute()
        logger.info("Contact request %s -> %s", request_id, status)
