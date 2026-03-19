"""Dashboard statistics — /api/admin/stats."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from src.auth import AdminAuthContext, require_admin_auth_with_permissions

router = APIRouter()


def _repo(request: Request):
    return request.app.state.container.admin.stats


@router.get("/stats")
async def get_stats(
    request: Request,
    _ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    return _repo(request).get_platform_stats()
