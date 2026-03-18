"""System config routes — /api/system/* (platform admin only).

CRUD for system_canonical_fields, system_term_mappings, system_categories,
system_category_rules, system_normalization_settings.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from src.auth import AdminAuthContext, require_admin_auth
from src.routes.serialization import to_dict

router = APIRouter(prefix="/api/system", tags=["system-config"])


def _svc(request: Request):
    return request.app.state.container.system_config_service


# -- Fields -------------------------------------------------------------------


class SystemFieldBody(BaseModel):
    section_type: str | None = None
    field_key: str | None = None
    display_name: str | None = None
    value_type_id: str | None = None
    type_metadata: dict[str, Any] | None = None
    is_required: bool | None = None
    show_in_review: bool | None = None
    show_in_export: bool | None = None
    sort_order: int | None = None
    is_active: bool | None = None


@router.get("/fields")
async def list_fields(request: Request, _auth: AdminAuthContext = Depends(require_admin_auth)):
    return [to_dict(f) for f in _svc(request).list_fields()]


@router.post("/fields")
async def create_field(
    body: SystemFieldBody,
    request: Request,
    _auth: AdminAuthContext = Depends(require_admin_auth),
):
    return to_dict(_svc(request).create_field(body.model_dump(exclude_none=True)))


@router.put("/fields/{field_id}")
async def update_field(
    field_id: str,
    body: SystemFieldBody,
    request: Request,
    _auth: AdminAuthContext = Depends(require_admin_auth),
):
    return to_dict(_svc(request).update_field(field_id, body.model_dump(exclude_none=True)))


# -- Mappings -----------------------------------------------------------------


class SystemMappingBody(BaseModel):
    canonical_field_id: str | None = None
    section_type: str | None = None
    match_mode: str | None = None
    match_value: str | None = None
    vendor_name_pattern: str | None = None
    priority: int | None = None
    is_active: bool | None = None
    is_ignored: bool | None = None
    cast_options: dict[str, Any] | None = None


@router.get("/mappings")
async def list_mappings(request: Request, _auth: AdminAuthContext = Depends(require_admin_auth)):
    return [to_dict(m) for m in _svc(request).list_mappings()]


@router.post("/mappings")
async def create_mapping(
    body: SystemMappingBody,
    request: Request,
    _auth: AdminAuthContext = Depends(require_admin_auth),
):
    return to_dict(_svc(request).create_mapping(body.model_dump(exclude_none=True)))


@router.put("/mappings/{mapping_id}")
async def update_mapping(
    mapping_id: str,
    body: SystemMappingBody,
    request: Request,
    _auth: AdminAuthContext = Depends(require_admin_auth),
):
    return to_dict(_svc(request).update_mapping(mapping_id, body.model_dump(exclude_none=True)))


# -- Categories ---------------------------------------------------------------


class SystemCategoryBody(BaseModel):
    code: str | None = None
    display_name: str | None = None
    description: str | None = None
    default_account: int | None = None
    default_sub_account: int | None = None
    sort_order: int | None = None
    is_active: bool | None = None


@router.get("/categories")
async def list_categories(
    request: Request, _auth: AdminAuthContext = Depends(require_admin_auth)
):
    return [to_dict(c) for c in _svc(request).list_categories()]


@router.post("/categories")
async def create_category(
    body: SystemCategoryBody,
    request: Request,
    _auth: AdminAuthContext = Depends(require_admin_auth),
):
    return to_dict(_svc(request).create_category(body.model_dump(exclude_none=True)))


@router.put("/categories/{category_id}")
async def update_category(
    category_id: str,
    body: SystemCategoryBody,
    request: Request,
    _auth: AdminAuthContext = Depends(require_admin_auth),
):
    return to_dict(
        _svc(request).update_category(category_id, body.model_dump(exclude_none=True))
    )


# -- Category Rules -----------------------------------------------------------


class SystemRuleBody(BaseModel):
    category_id: str | None = None
    match_mode: str | None = None
    match_source: str | None = None
    match_value: str | None = None
    vendor_name_pattern: str | None = None
    priority: int | None = None
    is_active: bool | None = None


@router.get("/rules")
async def list_rules(request: Request, _auth: AdminAuthContext = Depends(require_admin_auth)):
    return [to_dict(r) for r in _svc(request).list_rules()]


@router.post("/rules")
async def create_rule(
    body: SystemRuleBody,
    request: Request,
    _auth: AdminAuthContext = Depends(require_admin_auth),
):
    return to_dict(_svc(request).create_rule(body.model_dump(exclude_none=True)))


@router.put("/rules/{rule_id}")
async def update_rule(
    rule_id: str,
    body: SystemRuleBody,
    request: Request,
    _auth: AdminAuthContext = Depends(require_admin_auth),
):
    return to_dict(_svc(request).update_rule(rule_id, body.model_dump(exclude_none=True)))


# -- Normalization Settings ---------------------------------------------------


class SystemSettingBody(BaseModel):
    vendor_name_pattern: str | None = None
    setting_key: str | None = None
    value: str | None = None
    is_active: bool | None = None


@router.get("/settings")
async def list_settings(request: Request, _auth: AdminAuthContext = Depends(require_admin_auth)):
    return [to_dict(s) for s in _svc(request).list_settings()]


@router.post("/settings")
async def create_setting(
    body: SystemSettingBody,
    request: Request,
    _auth: AdminAuthContext = Depends(require_admin_auth),
):
    return to_dict(_svc(request).create_setting(body.model_dump(exclude_none=True)))


@router.put("/settings/{setting_id}")
async def update_setting(
    setting_id: str,
    body: SystemSettingBody,
    request: Request,
    _auth: AdminAuthContext = Depends(require_admin_auth),
):
    return to_dict(_svc(request).update_setting(setting_id, body.model_dump(exclude_none=True)))
