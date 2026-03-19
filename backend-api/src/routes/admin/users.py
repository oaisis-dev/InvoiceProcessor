"""User queries — /api/admin/users."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from src.auth import AdminAuthContext, check_permission, require_admin_auth_with_permissions

router = APIRouter()


def _repo(request: Request):
    return request.app.state.container.admin.user


@router.get("/users")
async def list_users(
    request: Request,
    search: str | None = None,
    page: int = 1,
    per_page: int = 20,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "read_orgs")
    return _repo(request).list_paginated(search=search, page=page, per_page=per_page)
