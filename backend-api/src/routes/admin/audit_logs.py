"""Audit log queries — /api/admin/audit-logs."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from src.auth import AdminAuthContext, check_permission, require_admin_auth_with_permissions

router = APIRouter()


def _repo(request: Request):
    return request.app.state.container.admin.audit_log


@router.get("/audit-logs")
async def list_audit_logs(
    request: Request,
    org_id: str | None = None,
    action: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    page: int = 1,
    per_page: int = 20,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "view_audit_logs")
    return _repo(request).list_paginated(
        org_id=org_id,
        action=action,
        date_from=date_from,
        date_to=date_to,
        page=page,
        per_page=per_page,
    )
