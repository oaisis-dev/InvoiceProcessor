"""Admin notification routes — /api/admin/notifications."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from src.auth import AdminAuthContext, require_admin_auth_with_permissions

router = APIRouter()


def _svc(request: Request):
    return request.app.state.container.notification_service


@router.get("/notifications")
async def list_admin_notifications(
    request: Request,
    category: str | None = None,
    unread_only: bool = False,
    cursor: str | None = None,
    limit: int = 20,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    svc = _svc(request)
    data = svc.list_admin_notifications(
        ctx.admin_id, category=category, unread_only=unread_only, cursor=cursor, limit=limit
    )
    return {"data": data}


@router.get("/notifications/unread-count")
async def admin_unread_count(
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    svc = _svc(request)
    count = svc.admin_unread_count(ctx.admin_id)
    return {"count": count}


class MarkReadBody(BaseModel):
    notification_ids: list[str]


@router.post("/notifications/mark-read")
async def admin_mark_read(
    body: MarkReadBody,
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    svc = _svc(request)
    svc.admin_mark_read(ctx.admin_id, body.notification_ids)
    return {"ok": True}


@router.post("/notifications/mark-all-read")
async def admin_mark_all_read(
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    svc = _svc(request)
    svc.admin_mark_all_read(ctx.admin_id)
    return {"ok": True}


class DismissBody(BaseModel):
    notification_ids: list[str]


@router.post("/notifications/dismiss")
async def admin_dismiss(
    body: DismissBody,
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    svc = _svc(request)
    svc.admin_dismiss(ctx.admin_id, body.notification_ids)
    return {"ok": True}
