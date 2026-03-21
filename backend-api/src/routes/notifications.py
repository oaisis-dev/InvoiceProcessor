"""Org notification routes — /api/org/notifications + /api/org/activity-events."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from src.auth import OrgAuthContext, require_org_auth

router = APIRouter(tags=["notifications"])


def _svc(request: Request):
    return request.app.state.container.notification_service


# -- Activity Events --


class CreateActivityEventBody(BaseModel):
    event_type: str
    category: str
    severity: str
    resource_type: str | None = None
    resource_id: str | None = None
    notification_policy: str
    payload: dict | None = None
    dedupe_key: str | None = None


@router.post("/api/org/activity-events")
async def create_activity_event(
    body: CreateActivityEventBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    from notifications.types import ActivityEventInput

    event = ActivityEventInput(
        org_id=auth.org_id,
        actor_user_id=auth.user_id,
        event_type=body.event_type,  # type: ignore[arg-type]
        category=body.category,  # type: ignore[arg-type]
        severity=body.severity,  # type: ignore[arg-type]
        notification_policy=body.notification_policy,  # type: ignore[arg-type]
        resource_type=body.resource_type,
        resource_id=body.resource_id,
        payload=body.payload or {},
        dedupe_key=body.dedupe_key,
    )
    svc = _svc(request)
    event_id = svc.append_activity_event(event)
    return {"activity_event_id": event_id}


# -- Notifications --


@router.get("/api/org/notifications")
async def list_notifications(
    request: Request,
    category: str | None = None,
    unread_only: bool = False,
    cursor: str | None = None,
    limit: int = 20,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    data = svc.list_notifications(
        auth.user_id, category=category, unread_only=unread_only, cursor=cursor, limit=limit
    )
    return {"data": data}


@router.get("/api/org/notifications/unread-count")
async def unread_count(
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    count = svc.unread_count(auth.user_id)
    return {"count": count}


class MarkReadBody(BaseModel):
    notification_ids: list[str]


@router.post("/api/org/notifications/mark-read")
async def mark_read(
    body: MarkReadBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    svc.mark_read(auth.user_id, body.notification_ids)
    return {"ok": True}


@router.post("/api/org/notifications/mark-all-read")
async def mark_all_read(
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    svc.mark_all_read(auth.user_id)
    return {"ok": True}


class DismissBody(BaseModel):
    notification_ids: list[str]


@router.post("/api/org/notifications/dismiss")
async def dismiss(
    body: DismissBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    svc.dismiss(auth.user_id, body.notification_ids)
    return {"ok": True}


# -- Preferences --


class UpsertPreferenceBody(BaseModel):
    category: str
    in_app_enabled: bool | None = None
    email_enabled: bool | None = None
    minimum_severity: str | None = None


@router.get("/api/org/notifications/preferences")
async def get_preferences(
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    data = svc.get_preferences(auth.user_id, auth.org_id)
    return {"data": data}


@router.put("/api/org/notifications/preferences")
async def upsert_preference(
    body: UpsertPreferenceBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    result = svc.upsert_preference(
        auth.user_id,
        auth.org_id,
        body.category,
        in_app_enabled=body.in_app_enabled,
        email_enabled=body.email_enabled,
        minimum_severity=body.minimum_severity,
    )
    return result
