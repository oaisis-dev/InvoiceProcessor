"""Org category and category rule routes — /api/org/categories, /api/org/category-rules."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from src.auth import OrgAuthContext, require_org_auth
from src.routes.serialization import to_dict

router = APIRouter(tags=["org-categories"])


def _cat_svc(request: Request):
    return request.app.state.container.org_category_service


# -- Categories ---------------------------------------------------------------


class CreateCategoryBody(BaseModel):
    code: str
    display_name: str
    description: str | None = None
    default_account: int | None = None
    default_sub_account: int | None = None
    sort_order: int = 0


class UpdateCategoryBody(BaseModel):
    display_name: str | None = None
    description: str | None = None
    default_account: int | None = None
    default_sub_account: int | None = None
    sort_order: int | None = None
    is_active: bool | None = None


class EnsureCategoryBody(BaseModel):
    system_category_id: str


@router.get("/api/org/categories")
async def list_categories(request: Request, auth: OrgAuthContext = Depends(require_org_auth)):
    svc = _cat_svc(request)
    categories = svc.list_active_categories(auth.org_id)
    return [to_dict(c) for c in categories]


@router.get("/api/org/categories/system")
async def list_system_categories(
    request: Request, auth: OrgAuthContext = Depends(require_org_auth)
):
    svc = _cat_svc(request)
    categories = svc.get_system_categories()
    return [to_dict(c) for c in categories]


@router.post("/api/org/categories")
async def create_category(
    body: CreateCategoryBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _cat_svc(request)
    result = svc.create_category(auth.org_id, body.model_dump(exclude_none=True))
    return to_dict(result)


@router.post("/api/org/categories/ensure")
async def ensure_category(
    body: EnsureCategoryBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _cat_svc(request)
    result = svc.ensure_org_category(auth.org_id, body.system_category_id)
    return to_dict(result)


@router.put("/api/org/categories/{category_id}")
async def update_category(
    category_id: str,
    body: UpdateCategoryBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _cat_svc(request)
    data = body.model_dump(exclude_none=True)
    if not data:
        raise HTTPException(status_code=400, detail="No fields to update")
    result = svc.update_category(auth.org_id, category_id, data)
    return to_dict(result)


@router.delete("/api/org/categories/{category_id}")
async def delete_category(
    category_id: str,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _cat_svc(request)
    svc.delete_category(auth.org_id, category_id)
    return {"ok": True}


# -- Category Rules -----------------------------------------------------------


class CreateRuleBody(BaseModel):
    category_id: str
    match_mode: str = "contains"
    match_source: str = "description"
    match_value: str = ""
    vendor_name_pattern: str | None = None
    priority: int = 0
    system_category_id: str | None = None


class UpdateRuleBody(BaseModel):
    category_id: str | None = None
    match_mode: str | None = None
    match_source: str | None = None
    match_value: str | None = None
    vendor_name_pattern: str | None = None
    priority: int | None = None
    is_active: bool | None = None


@router.get("/api/org/category-rules")
async def list_rules(request: Request, auth: OrgAuthContext = Depends(require_org_auth)):
    svc = _cat_svc(request)
    rules = svc.list_active_rules(auth.org_id)
    return [to_dict(r) for r in rules]


@router.post("/api/org/category-rules")
async def create_rule(
    body: CreateRuleBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _cat_svc(request)
    data = body.model_dump(exclude_none=True, exclude={"system_category_id"})
    result = svc.create_rule(auth.org_id, data, system_category_id=body.system_category_id)
    return to_dict(result)


@router.put("/api/org/category-rules/{rule_id}")
async def update_rule(
    rule_id: str,
    body: UpdateRuleBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _cat_svc(request)
    data = body.model_dump(exclude_none=True)
    if not data:
        raise HTTPException(status_code=400, detail="No fields to update")
    result = svc.update_rule(auth.org_id, rule_id, data)
    return to_dict(result)


@router.delete("/api/org/category-rules/{rule_id}")
async def delete_rule(
    rule_id: str,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _cat_svc(request)
    svc.delete_rule(auth.org_id, rule_id)
    return {"ok": True}
