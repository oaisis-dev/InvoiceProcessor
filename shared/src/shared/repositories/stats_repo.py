"""Repository for admin dashboard statistics (count queries)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from shared.db import SupabaseClientManager


class StatsRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def get_platform_stats(self) -> dict[str, int]:
        """Run 6 count queries and return platform stats."""
        seven_days_ago = (datetime.now(UTC) - timedelta(days=7)).isoformat()

        orgs_resp = (
            self._db.client.table("organizations")
            .select("id", count="exact", head=True)
            .execute()
        )
        users_resp = (
            self._db.client.table("users")
            .select("id", count="exact", head=True)
            .execute()
        )
        invoices_resp = (
            self._db.client.table("invoices")
            .select("id", count="exact", head=True)
            .execute()
        )
        week_invoices_resp = (
            self._db.client.table("invoices")
            .select("id", count="exact", head=True)
            .gte("created_at", seven_days_ago)
            .execute()
        )
        paid_orgs_resp = (
            self._db.client.table("organizations")
            .select("id", count="exact", head=True)
            .not_.is_("payment_subscription_id", "null")
            .execute()
        )
        pending_contacts_resp = (
            self._db.client.table("contact_requests")
            .select("id", count="exact", head=True)
            .eq("status", "pending")
            .execute()
        )

        return {
            "total_orgs": orgs_resp.count or 0,
            "total_users": users_resp.count or 0,
            "total_invoices": invoices_resp.count or 0,
            "invoices_this_week": week_invoices_resp.count or 0,
            "paid_orgs": paid_orgs_resp.count or 0,
            "pending_contact_requests": pending_contacts_resp.count or 0,
        }
