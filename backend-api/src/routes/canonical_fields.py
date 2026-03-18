"""Org canonical field routes — /api/org/fields."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from src.auth import OrgAuthContext, require_org_auth
from src.routes.serialization import to_dict

router = APIRouter(prefix="/api/org/fields", tags=["org-fields"])


def _svc(request: Request):
    return request.app.state.container.org_field_service


class CreateFieldBody(BaseModel):
    section_type: str
    field_key: str
    display_name: str
    value_type_id: str
    type_metadata: dict | None = None
    is_required: bool = False
    show_in_review: bool = True
    show_in_export: bool = True
    sort_order: int = 0


class UpdateFieldBody(BaseModel):
    display_name: str | None = None
    is_required: bool | None = None
    show_in_review: bool | None = None
    show_in_export: bool | None = None
    sort_order: int | None = None
    is_active: bool | None = None


class EnsureFieldBody(BaseModel):
    system_field_id: str


@router.get("")
async def list_fields(request: Request, auth: OrgAuthContext = Depends(require_org_auth)):
    svc = _svc(request)
    fields = svc.list_all(auth.org_id)
    return [to_dict(f) for f in fields]


@router.get("/system")
async def list_system_fields(request: Request, auth: OrgAuthContext = Depends(require_org_auth)):
    svc = _svc(request)
    fields = svc.get_system_fields()
    return [to_dict(f) for f in fields]


@router.post("")
async def create_field(
    body: CreateFieldBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    data = body.model_dump(exclude_none=True)
    result = svc.create_custom(auth.org_id, data)
    return to_dict(result)


@router.post("/ensure")
async def ensure_field(
    body: EnsureFieldBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    """Lazy copy-on-reference: ensure a system field exists as an org field."""
    svc = _svc(request)
    result = svc.ensure_org_field(auth.org_id, body.system_field_id)
    return to_dict(result)


@router.put("/{field_id}")
async def update_field(
    field_id: str,
    body: UpdateFieldBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    data = body.model_dump(exclude_none=True)
    if not data:
        raise HTTPException(status_code=400, detail="No fields to update")
    result = svc.update(auth.org_id, field_id, data)
    return to_dict(result)


@router.delete("/{field_id}")
async def delete_field(
    field_id: str,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    svc.delete(auth.org_id, field_id)
    return {"ok": True}
