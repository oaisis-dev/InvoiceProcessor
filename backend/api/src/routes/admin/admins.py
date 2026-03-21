"""CRUD for platform admins — /api/admin/admins."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from src.auth import AdminAuthContext, check_permission, require_admin_auth_with_permissions

router = APIRouter()

VALID_PERMISSIONS = [
    "read_orgs",
    "manage_billing",
    "impersonate",
    "manage_plans",
    "view_audit_logs",
    "manage_platform",
]


def _repo(request: Request):
    return request.app.state.container.admin.platform_admin


class CreateAdminBody(BaseModel):
    email: str
    display_name: str | None = None
    permissions: list[str]


class UpdateAdminBody(BaseModel):
    id: str
    display_name: str | None = None
    permissions: list[str] | None = None
    is_active: bool | None = None


def _validate_permissions(perms: list[str]) -> None:
    invalid = [p for p in perms if p not in VALID_PERMISSIONS]
    if invalid:
        raise HTTPException(status_code=400, detail=f"Invalid permissions: {invalid}")


@router.get("/admins")
async def list_admins(
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "manage_platform")
    return _repo(request).list_all()


@router.post("/admins", status_code=201)
async def create_admin(
    body: CreateAdminBody,
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "manage_platform")
    _validate_permissions(body.permissions)
    return _repo(request).create({
        "email": body.email.strip().lower(),
        "display_name": body.display_name.strip() if body.display_name else None,
        "permissions": body.permissions,
    })


@router.put("/admins/{admin_id}")
async def update_admin(
    admin_id: str,
    body: UpdateAdminBody,
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "manage_platform")

    # Self-protection
    if admin_id == ctx.admin_id and body.is_active is False:
        raise HTTPException(status_code=400, detail="Cannot deactivate your own account")
    if (
        admin_id == ctx.admin_id
        and body.permissions is not None
        and "manage_platform" not in body.permissions
    ):
        raise HTTPException(
            status_code=400, detail="Cannot remove manage_platform from your own account"
        )

    updates: dict[str, Any] = {}
    if body.display_name is not None:
        updates["display_name"] = body.display_name.strip() or None
    if body.permissions is not None:
        _validate_permissions(body.permissions)
        updates["permissions"] = body.permissions
    if body.is_active is not None:
        updates["is_active"] = body.is_active

    return _repo(request).update(admin_id, updates)


@router.delete("/admins/{admin_id}")
async def delete_admin(
    admin_id: str,
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "manage_platform")

    if admin_id == ctx.admin_id:
        raise HTTPException(status_code=400, detail="Cannot delete your own account")

    _repo(request).delete(admin_id)
    return {"success": True}
