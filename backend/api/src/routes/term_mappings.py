"""Org term mapping routes — /api/org/mappings."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from src.auth import OrgAuthContext, require_org_auth
from src.routes.serialization import to_dict

router = APIRouter(prefix="/api/org/mappings", tags=["org-mappings"])


def _svc(request: Request):
    return request.app.state.container.org_mapping_service


class CreateMappingBody(BaseModel):
    canonical_field_id: str
    section_type: str
    match_mode: str = "exact"
    match_value: str = ""
    vendor_name_pattern: str | None = None
    priority: int = 0
    is_active: bool = True
    is_ignored: bool = False
    cast_options: dict | None = None
    system_field_id: str | None = None


class UpdateMappingBody(BaseModel):
    canonical_field_id: str | None = None
    match_mode: str | None = None
    match_value: str | None = None
    vendor_name_pattern: str | None = None
    priority: int | None = None
    is_active: bool | None = None
    is_ignored: bool | None = None
    cast_options: dict | None = None


@router.get("")
async def list_mappings(request: Request, auth: OrgAuthContext = Depends(require_org_auth)):
    svc = _svc(request)
    mappings = svc.list_all(auth.org_id)
    return [to_dict(m) for m in mappings]


@router.get("/{mapping_id}")
async def get_mapping(
    mapping_id: str, request: Request, auth: OrgAuthContext = Depends(require_org_auth)
):
    svc = _svc(request)
    mapping = svc.get(auth.org_id, mapping_id)
    if not mapping:
        raise HTTPException(status_code=404, detail="Mapping not found")
    return to_dict(mapping)


@router.post("")
async def create_mapping(
    body: CreateMappingBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    data = body.model_dump(exclude_none=True, exclude={"system_field_id"})
    result = svc.create(auth.org_id, data, system_field_id=body.system_field_id)
    return to_dict(result)


@router.put("/{mapping_id}")
async def update_mapping(
    mapping_id: str,
    body: UpdateMappingBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    data = body.model_dump(exclude_none=True)
    if not data:
        raise HTTPException(status_code=400, detail="No fields to update")
    result = svc.update(auth.org_id, mapping_id, data)
    return to_dict(result)


@router.delete("/{mapping_id}")
async def delete_mapping(
    mapping_id: str,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    svc.delete(auth.org_id, mapping_id)
    return {"ok": True}
