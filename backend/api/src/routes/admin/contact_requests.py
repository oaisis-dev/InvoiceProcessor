"""Contact requests — /api/admin/contact-requests."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from src.auth import AdminAuthContext, check_permission, require_admin_auth_with_permissions

router = APIRouter()

VALID_STATUSES = ["pending", "contacted", "resolved"]


def _repo(request: Request):
    return request.app.state.container.admin.contact_request


@router.get("/contact-requests")
async def list_contact_requests(
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "manage_platform")
    return {"requests": _repo(request).list_all()}


class UpdateContactRequestBody(BaseModel):
    status: str


@router.put("/contact-requests/{request_id}")
async def update_contact_request(
    request_id: str,
    body: UpdateContactRequestBody,
    request: Request,
    ctx: AdminAuthContext = Depends(require_admin_auth_with_permissions),
):
    check_permission(ctx, "manage_platform")
    if body.status not in VALID_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status: {body.status}")
    _repo(request).update_status(request_id, body.status, responded_by=ctx.email)
    return {"success": True}
