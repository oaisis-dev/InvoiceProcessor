"""GET /api/admin/me — return current admin context with permissions."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from src.auth import AdminAuthContext, require_admin_auth_with_permissions

router = APIRouter()


@router.get("/me")
async def get_me(
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    return {
        "adminId": ctx.admin_id,
        "email": ctx.email,
        "displayName": ctx.display_name,
        "permissions": ctx.permissions,
    }
