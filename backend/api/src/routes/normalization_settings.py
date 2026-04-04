"""Org normalization settings routes — /api/org/normalization-settings."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from src.auth import OrgAuthContext, require_org_auth
from src.routes.serialization import to_dict

router = APIRouter(prefix="/api/org/normalization-settings", tags=["org-settings"])


def _svc(request: Request):
    return request.app.state.container.org_settings_service


class CreateSettingBody(BaseModel):
    setting_key: str
    value: str
    vendor_name_pattern: str | None = None


class UpdateSettingBody(BaseModel):
    value: str | None = None


@router.get("")
async def list_settings(
    request: Request,
    vendor_name_pattern: str | None = Query(None),
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    if vendor_name_pattern:
        settings = svc.list_vendor_overrides(auth.org_id, vendor_name_pattern)
    else:
        settings = svc.list_all(auth.org_id)
    return [to_dict(s) for s in settings]


@router.get("/defaults")
async def list_defaults(request: Request, auth: OrgAuthContext = Depends(require_org_auth)):
    svc = _svc(request)
    settings = svc.list_org_defaults(auth.org_id)
    return [to_dict(s) for s in settings]


@router.get("/system-defaults")
async def get_system_defaults(
    request: Request, auth: OrgAuthContext = Depends(require_org_auth)
):
    """Return global system defaults as a {setting_key: value} dict (read-only).

    Reads from format_options WHERE is_default=TRUE.
    """
    from shared.repositories.format_options_repo import FormatOptionsRepository

    db = request.app.state.container.db
    repo = FormatOptionsRepository(db)
    return repo.get_defaults()


@router.post("")
async def create_setting(
    body: CreateSettingBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    data = body.model_dump(exclude_none=True)
    result = svc.create(auth.org_id, data)
    return to_dict(result)


@router.put("/{setting_id}")
async def update_setting(
    setting_id: str,
    body: UpdateSettingBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    data = body.model_dump(exclude_none=True)
    if not data:
        raise HTTPException(status_code=400, detail="No fields to update")
    result = svc.update(auth.org_id, setting_id, data)
    return to_dict(result)


@router.delete("/{setting_id}")
async def delete_setting(
    setting_id: str,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    svc.delete(auth.org_id, setting_id)
    return {"ok": True}
