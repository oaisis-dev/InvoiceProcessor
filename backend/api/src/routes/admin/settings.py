"""Platform settings — /api/admin/settings."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from src.auth import AdminAuthContext, check_permission, require_admin_auth_with_permissions

router = APIRouter()


def _repo(request: Request):
    return request.app.state.container.admin.platform_settings


@router.get("/settings")
async def list_settings(
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "manage_platform")
    return _repo(request).list_all()


class UpdateSettingBody(BaseModel):
    value: Any


@router.put("/settings/{key}")
async def update_setting(
    key: str,
    body: UpdateSettingBody,
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "manage_platform")
    _repo(request).upsert(key, body.value, updated_by=ctx.admin_id)
    return {"success": True}
