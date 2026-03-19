"""Repository for admin-panel organization queries (list + detail)."""

from __future__ import annotations

import logging
from typing import Any

from shared.db import SupabaseClientManager

logger = logging.getLogger(__name__)


class OrganizationAdminRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_paginated(
        self,
        search: str | None = None,
        page: int = 1,
        per_page: int = 20,
    ) -> dict[str, Any]:
        """Return { data: [...], total: int } with member/invoice counts."""
        offset_from = (page - 1) * per_page
        offset_to = offset_from + per_page - 1

        query = (
            self._db.client.table("organizations")
            .select("*", count="exact")
            .order("created_at", desc=True)
            .range(offset_from, offset_to)
        )

        if search:
            query = query.or_(f"name.ilike.%{search}%,slug.ilike.%{search}%")

        response = query.execute()
        orgs: list[dict[str, Any]] = response.data or []
        total: int = response.count or 0

        if not orgs:
            return {"data": [], "total": total}

        org_ids = [o["id"] for o in orgs]

        members_resp = (
            self._db.client.table("users")
            .select("org_id")
            .in_("org_id", org_ids)
            .eq("is_active", True)
            .execute()
        )
        invoices_resp = (
            self._db.client.table("invoices")
            .select("org_id")
            .in_("org_id", org_ids)
            .execute()
        )

        member_counts: dict[str, int] = {}
        for u in members_resp.data or []:
            member_counts[u["org_id"]] = member_counts.get(u["org_id"], 0) + 1

        invoice_counts: dict[str, int] = {}
        for i in invoices_resp.data or []:
            invoice_counts[i["org_id"]] = invoice_counts.get(i["org_id"], 0) + 1

        data = []
        for org in orgs:
            org["member_count"] = member_counts.get(org["id"], 0)
            org["invoice_count"] = invoice_counts.get(org["id"], 0)
            data.append(org)

        return {"data": data, "total": total}

    def get_detail(self, org_id: str) -> dict[str, Any]:
        """Fetch org + members + locations + recent invoices + email accounts."""
        org_resp = (
            self._db.client.table("organizations")
            .select("*")
            .eq("id", org_id)
            .maybe_single()
            .execute()
        )
        if not org_resp or not org_resp.data:
            raise RuntimeError(f"Organization not found: {org_id}")

        members_resp = (
            self._db.client.table("users")
            .select("id, email, display_name, role, is_active, created_at")
            .eq("org_id", org_id)
            .order("created_at", desc=False)
            .execute()
        )
        locations_resp = (
            self._db.client.table("locations")
            .select("id, name, address, is_active, is_default, created_at")
            .eq("org_id", org_id)
            .order("created_at", desc=False)
            .execute()
        )
        invoices_resp = (
            self._db.client.table("invoices")
            .select("id, status, vendor_name, total_amount, source, created_at")
            .eq("org_id", org_id)
            .order("created_at", desc=True)
            .limit(10)
            .execute()
        )
        email_resp = (
            self._db.client.table("email_accounts")
            .select("id, email_address, provider, is_active, created_at")
            .eq("org_id", org_id)
            .order("created_at", desc=False)
            .execute()
        )

        return {
            "organization": org_resp.data,
            "members": members_resp.data or [],
            "locations": locations_resp.data or [],
            "recentInvoices": invoices_resp.data or [],
            "emailAccounts": email_resp.data or [],
        }
