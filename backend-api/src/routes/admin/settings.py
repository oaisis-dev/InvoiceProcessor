"""Platform settings — /api/admin/settings."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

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
