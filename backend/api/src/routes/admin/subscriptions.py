"""Subscription plan and org billing routes."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from src.auth import AdminAuthContext, check_permission, require_admin_auth_with_permissions

router = APIRouter()


def _repo(request: Request):
    return request.app.state.container.admin.subscription


class UpsertPlanBody(BaseModel):
    id: str | None = None
    name: str | None = None
    display_name: str | None = None
    description: str | None = None
    monthly_invoice_limit: int | None = None
    max_users: int | None = None
    price_monthly: float | None = None
    price_yearly: float | None = None
    is_active: bool | None = None
    sort_order: int | None = None
    features: dict[str, Any] | None = None


class UpdateOrgSubscriptionBody(BaseModel):
    plan_id: str | None = None
    monthly_invoice_limit: int | None = None
    max_users: int | None = None
    subscription_status: str | None = None
    grace_period_end: str | None = None


@router.get("/subscription-plans")
async def list_plans(
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "manage_plans")
    return _repo(request).list_plans()


@router.post("/subscription-plans")
async def upsert_plan(
    body: UpsertPlanBody,
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "manage_plans")
    return _repo(request).upsert_plan(body.model_dump(exclude_none=True))


@router.get("/organizations/{org_id}/subscription")
async def get_org_subscription(
    org_id: str,
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "manage_billing")
    return _repo(request).get_org_subscription(org_id)


@router.put("/organizations/{org_id}/subscription")
async def update_org_subscription(
    org_id: str,
    body: UpdateOrgSubscriptionBody,
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "manage_billing")
    _repo(request).update_org_subscription(org_id, body.model_dump(exclude_none=True))
    return {"success": True}
