"""Repository for admin-panel audit log queries (paginated + filtered)."""

from __future__ import annotations

import logging
from typing import Any

from shared.db import SupabaseClientManager

logger = logging.getLogger(__name__)


class AuditLogRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_paginated(
        self,
        org_id: str | None = None,
        action: str | None = None,
        date_from: str | None = None,
        date_to: str | None = None,
        page: int = 1,
        per_page: int = 20,
    ) -> dict[str, Any]:
        """Return { data: [...], total: int } with user_email and org_name."""
        offset_from = (page - 1) * per_page
        offset_to = offset_from + per_page - 1

        query = (
            self._db.client.table("audit_logs")
            .select("*, users(email), organizations(name)", count="exact")
            .order("created_at", desc=True)
            .range(offset_from, offset_to)
        )

        if org_id:
            query = query.eq("org_id", org_id)
        if action:
            query = query.eq("action", action)
        if date_from:
            query = query.gte("created_at", date_from)
        if date_to:
            query = query.lte("created_at", date_to)

        response = query.execute()
        rows: list[dict[str, Any]] = response.data or []
        total: int = response.count or 0

        data = []
        for row in rows:
            user = row.pop("users", None) or {}
            org = row.pop("organizations", None) or {}
            data.append({
                "id": row["id"],
                "org_id": row.get("org_id"),
                "user_id": row.get("user_id"),
                "action": row["action"],
                "resource_type": row.get("resource_type"),
                "resource_id": row.get("resource_id"),
                "changes": row.get("changes"),
                "ip_address": row.get("ip_address"),
                "created_at": row["created_at"],
                "user_email": user.get("email"),
                "org_name": org.get("name"),
            })

        return {"data": data, "total": total}
