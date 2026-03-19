"""Organization queries — /api/admin/organizations."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from src.auth import AdminAuthContext, check_permission, require_admin_auth_with_permissions

router = APIRouter()


def _repo(request: Request):
    return request.app.state.container.admin.organization


@router.get("/organizations")
async def list_organizations(
    request: Request,
    search: str | None = None,
    page: int = 1,
    per_page: int = 20,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "read_orgs")
    return _repo(request).list_paginated(search=search, page=page, per_page=per_page)


@router.get("/organizations/{org_id}")
async def get_organization(
    org_id: str,
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "read_orgs")
    return _repo(request).get_detail(org_id)
