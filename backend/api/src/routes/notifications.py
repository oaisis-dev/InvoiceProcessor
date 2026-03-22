"""Org notification routes — /api/org/notifications + /api/org/activity-events."""

from __future__ import annotations

import os

import logging

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from src.auth import OrgAuthContext, require_org_auth

logger = logging.getLogger(__name__)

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


# -- Internal Activity Events (service-to-service) --


def _require_internal_key(request: Request) -> None:
    """Verify X-Internal-Key header for service-to-service calls."""
    expected = os.environ.get("INTERNAL_API_KEY", "")
    if not expected:
        raise HTTPException(status_code=500, detail="INTERNAL_API_KEY not configured")
    provided = request.headers.get("X-Internal-Key", "")
    if provided != expected:
        raise HTTPException(status_code=401, detail="Invalid internal key")


class CreateInternalActivityEventBody(BaseModel):
    org_id: str | None = None
    actor_user_id: str | None = None
    event_type: str
    category: str
    severity: str
    resource_type: str | None = None
    resource_id: str | None = None
    notification_policy: str
    payload: dict | None = None
    dedupe_key: str | None = None


@router.post("/api/internal/activity-events")
async def create_internal_activity_event(
    body: CreateInternalActivityEventBody,
    request: Request,
    _: None = Depends(_require_internal_key),
):
    """Create an activity event without org auth (service-to-service).

    Used by Next.js routes that lack standard Clerk auth context
    (onboarding, invitation claim/decline).
    """
    from notifications.types import ActivityEventInput

    event = ActivityEventInput(
        org_id=body.org_id,
        actor_user_id=body.actor_user_id,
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


# -- Resource Activity History --


@router.get("/api/org/activity-events/by-resource")
async def list_activity_events_by_resource(
    request: Request,
    resource_type: str,
    resource_id: str,
    limit: int = Query(50, ge=1, le=500),
    auth: OrgAuthContext = Depends(require_org_auth),
):
    """List activity events for a specific resource with actor info.

    Used by the invoice history timeline.
    """
    svc = _svc(request)
    events = svc.list_events_for_resource(
        auth.org_id, resource_type, resource_id, limit=limit
    )

    # Resolve actor info from users table
    actor_ids = list({
        e["actor_user_id"] for e in events if e.get("actor_user_id")
    })
    actor_map: dict[str, dict] = {}
    if actor_ids:
        try:
            db = request.app.state.container.db
            response = (
                db.client.table("users")
                .select("id, email, display_name")
                .in_("id", actor_ids)
                .execute()
            )
            for user in (response.data or []):
                actor_map[user["id"]] = {
                    "id": user["id"],
                    "email": user.get("email"),
                    "display_name": user.get("display_name"),
                }
        except Exception:
            logger.warning("Failed to resolve actor info for activity events", exc_info=True)

    history = []
    for e in events:
        actor_id = e.get("actor_user_id")
        history.append({
            "id": e["id"],
            "action": e["event_type"],
            "resource_type": e.get("resource_type", resource_type),
            "resource_id": e.get("resource_id"),
            "changes": e.get("payload"),
            "created_at": e["created_at"],
            "actor": actor_map.get(actor_id) if actor_id else None,
        })

    return {"history": history}
