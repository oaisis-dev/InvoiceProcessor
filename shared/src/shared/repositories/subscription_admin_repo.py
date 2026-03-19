"""Repository for admin-panel subscription/billing queries."""

from __future__ import annotations

import logging
from typing import Any

from shared.db import SupabaseClientManager

logger = logging.getLogger(__name__)


class SubscriptionAdminRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_plans(self) -> list[dict[str, Any]]:
        response = (
            self._db.client.table("subscription_plans")
            .select("*")
            .order("sort_order", desc=False)
            .execute()
        )
        return response.data or []

    def upsert_plan(self, data: dict[str, Any]) -> dict[str, Any]:
        plan_id = data.pop("id", None)
        if plan_id:
            response = (
                self._db.client.table("subscription_plans")
                .update(data)
                .eq("id", plan_id)
                .execute()
            )
        else:
            response = (
                self._db.client.table("subscription_plans")
                .insert(data)
                .execute()
            )
        rows: list[dict[str, Any]] = response.data or []
        if not rows:
            raise RuntimeError("Failed to upsert subscription plan")
        return rows[0]

    def get_org_subscription(self, org_id: str) -> dict[str, Any]:
        org_resp = (
            self._db.client.table("organizations")
            .select(
                "id, name, workspace_type, plan_id, payment_customer_id, "
                "payment_subscription_id, payment_provider, subscription_status, "
                "grace_period_end, monthly_invoice_limit, max_users"
            )
            .eq("id", org_id)
            .maybe_single()
            .execute()
        )
        if not org_resp or not org_resp.data:
            raise RuntimeError(f"Organization not found: {org_id}")

        org = org_resp.data

        plan = None
        if org.get("plan_id"):
            plan_resp = (
                self._db.client.table("subscription_plans")
                .select("*")
                .eq("id", org["plan_id"])
                .maybe_single()
                .execute()
            )
            if plan_resp and plan_resp.data:
                plan = plan_resp.data

        usage_resp = self._db.client.rpc(
            "get_subscription_usage", {"p_org_id": org_id}
        ).execute()
        usage_data = usage_resp.data
        if isinstance(usage_data, list):
            usage = usage_data[0] if usage_data else None
        else:
            usage = usage_data

        return {"org": org, "plan": plan, "usage": usage}

    def update_org_subscription(
        self, org_id: str, updates: dict[str, Any]
    ) -> None:
        # If plan_id is changing, copy limits from the plan
        if updates.get("plan_id") and not updates.get("monthly_invoice_limit"):
            plan_resp = (
                self._db.client.table("subscription_plans")
                .select("monthly_invoice_limit, max_users")
                .eq("id", updates["plan_id"])
                .maybe_single()
                .execute()
            )
            if plan_resp and plan_resp.data:
                updates["monthly_invoice_limit"] = plan_resp.data[
                    "monthly_invoice_limit"
                ]
                updates["max_users"] = plan_resp.data["max_users"]

        self._db.client.table("organizations").update(updates).eq(
            "id", org_id
        ).execute()
        logger.info("Updated org subscription: %s", org_id)
