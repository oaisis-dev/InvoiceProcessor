"""Format options routes — /api/format-options (read-only, shared reference data)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from src.auth import OrgAuthContext, require_org_auth
from src.routes.serialization import to_dict

router = APIRouter(prefix="/api/format-options", tags=["format-options"])


def _svc(request: Request):
    return request.app.state.container.format_options_service


@router.get("")
async def list_all(request: Request, _auth: OrgAuthContext = Depends(require_org_auth)):
    svc = _svc(request)
    options = svc.list_all()
    return [to_dict(o) for o in options]


@router.get("/grouped")
async def list_grouped(request: Request, _auth: OrgAuthContext = Depends(require_org_auth)):
    svc = _svc(request)
    grouped = svc.get_grouped()
    return {key: [to_dict(o) for o in opts] for key, opts in grouped.items()}


@router.get("/{setting_key}")
async def list_by_key(
    setting_key: str, request: Request, _auth: OrgAuthContext = Depends(require_org_auth)
):
    svc = _svc(request)
    options = svc.list_by_key(setting_key)
    return [to_dict(o) for o in options]
