"""Repository for admin-panel user queries (paginated list with org join)."""

from __future__ import annotations

import logging
from typing import Any

from shared.db import SupabaseClientManager

logger = logging.getLogger(__name__)


class UserAdminRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_paginated(
        self,
        search: str | None = None,
        page: int = 1,
        per_page: int = 20,
    ) -> dict[str, Any]:
        """Return { data: [...], total: int } with org name/slug."""
        offset_from = (page - 1) * per_page
        offset_to = offset_from + per_page - 1

        query = (
            self._db.client.table("users")
            .select(
                "id, email, display_name, role, is_active, created_at, org_id, "
                "organizations(name, slug)",
                count="exact",
            )
            .order("created_at", desc=True)
            .range(offset_from, offset_to)
        )

        if search:
            query = query.or_(
                f"email.ilike.%{search}%,display_name.ilike.%{search}%"
            )

        response = query.execute()
        rows: list[dict[str, Any]] = response.data or []
        total: int = response.count or 0

        data = []
        for row in rows:
            org = row.pop("organizations", None) or {}
            data.append({
                "id": row["id"],
                "email": row["email"],
                "display_name": row.get("display_name"),
                "role": row["role"],
                "is_active": row["is_active"],
                "created_at": row["created_at"],
                "org_id": row["org_id"],
                "org_name": org.get("name", "Unknown"),
                "org_slug": org.get("slug", ""),
            })

        return {"data": data, "total": total}
