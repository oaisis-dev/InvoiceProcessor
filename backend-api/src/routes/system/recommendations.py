"""System recommendation routes — /api/system/recommendations (platform admin only)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from src.auth import AdminAuthContext, require_admin_auth
from src.routes.serialization import to_dict

router = APIRouter(prefix="/api/system/recommendations", tags=["system-recommendations"])


def _svc(request: Request):
    return request.app.state.container.system_recommendation_service


class PromoteTermBody(BaseModel):
    promoted_to_id: str | None = None


class PromoteCategoryBody(BaseModel):
    promoted_to_id: str | None = None


# -- Term recommendations -----------------------------------------------------


@router.get("/terms")
async def list_pending_terms(
    request: Request, _auth: AdminAuthContext = Depends(require_admin_auth)
):
    return [to_dict(r) for r in _svc(request).list_pending_terms()]


@router.post("/terms/{rec_id}/promote")
async def promote_term(
    rec_id: str,
    body: PromoteTermBody,
    request: Request,
    auth: AdminAuthContext = Depends(require_admin_auth),
):
    result = _svc(request).promote_term(rec_id, body.promoted_to_id, auth.admin_id)
    return to_dict(result)


@router.post("/terms/{rec_id}/dismiss")
async def dismiss_term(
    rec_id: str,
    request: Request,
    auth: AdminAuthContext = Depends(require_admin_auth),
):
    result = _svc(request).dismiss_term(rec_id, auth.admin_id)
    return to_dict(result)


# -- Category recommendations -------------------------------------------------


@router.get("/categories")
async def list_pending_categories(
    request: Request, _auth: AdminAuthContext = Depends(require_admin_auth)
):
    return [to_dict(r) for r in _svc(request).list_pending_categories()]


@router.post("/categories/{rec_id}/promote")
async def promote_category(
    rec_id: str,
    body: PromoteCategoryBody,
    request: Request,
    auth: AdminAuthContext = Depends(require_admin_auth),
):
    result = _svc(request).promote_category(rec_id, body.promoted_to_id, auth.admin_id)
    return to_dict(result)


@router.post("/categories/{rec_id}/dismiss")
async def dismiss_category(
    rec_id: str,
    request: Request,
    auth: AdminAuthContext = Depends(require_admin_auth),
):
    result = _svc(request).dismiss_category(rec_id, auth.admin_id)
    return to_dict(result)
