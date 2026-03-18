"""Org recommendation routes — /api/org/recommendations."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from src.auth import OrgAuthContext, require_org_auth
from src.routes.serialization import to_dict

router = APIRouter(prefix="/api/org/recommendations", tags=["org-recommendations"])


def _svc(request: Request):
    return request.app.state.container.org_recommendation_service


class ResolveTermBody(BaseModel):
    mapping_id: str


class ResolveCategoryBody(BaseModel):
    rule_id: str


# -- Term recommendations -----------------------------------------------------


@router.get("/terms")
async def list_pending_terms(
    request: Request, auth: OrgAuthContext = Depends(require_org_auth)
):
    svc = _svc(request)
    recs = svc.list_pending_terms(auth.org_id)
    return [to_dict(r) for r in recs]


@router.get("/terms/{rec_id}")
async def get_term(
    rec_id: str, request: Request, auth: OrgAuthContext = Depends(require_org_auth)
):
    svc = _svc(request)
    rec = svc.get_term(auth.org_id, rec_id)
    if not rec:
        raise HTTPException(status_code=404, detail="Recommendation not found")
    return to_dict(rec)


@router.post("/terms/{rec_id}/resolve")
async def resolve_term(
    rec_id: str,
    body: ResolveTermBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    result = svc.resolve_term(auth.org_id, rec_id, body.mapping_id)
    return to_dict(result)


@router.post("/terms/{rec_id}/dismiss")
async def dismiss_term(
    rec_id: str, request: Request, auth: OrgAuthContext = Depends(require_org_auth)
):
    svc = _svc(request)
    result = svc.dismiss_term(auth.org_id, rec_id)
    return to_dict(result)


# -- Category recommendations -------------------------------------------------


@router.get("/categories")
async def list_pending_categories(
    request: Request, auth: OrgAuthContext = Depends(require_org_auth)
):
    svc = _svc(request)
    recs = svc.list_pending_categories(auth.org_id)
    return [to_dict(r) for r in recs]


@router.get("/categories/{rec_id}")
async def get_category(
    rec_id: str, request: Request, auth: OrgAuthContext = Depends(require_org_auth)
):
    svc = _svc(request)
    rec = svc.get_category(auth.org_id, rec_id)
    if not rec:
        raise HTTPException(status_code=404, detail="Recommendation not found")
    return to_dict(rec)


@router.post("/categories/{rec_id}/resolve")
async def resolve_category(
    rec_id: str,
    body: ResolveCategoryBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    result = svc.resolve_category(auth.org_id, rec_id, body.rule_id)
    return to_dict(result)


@router.post("/categories/{rec_id}/dismiss")
async def dismiss_category(
    rec_id: str, request: Request, auth: OrgAuthContext = Depends(require_org_auth)
):
    svc = _svc(request)
    result = svc.dismiss_category(auth.org_id, rec_id)
    return to_dict(result)
