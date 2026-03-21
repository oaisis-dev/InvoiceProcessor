"""Pydantic models for dispatcher payloads and internal data transfer."""

from __future__ import annotations

from pydantic import BaseModel


class DispatchPayload(BaseModel):
    """Pub/Sub message payload for notification dispatch."""

    activity_event_id: str


class RecipientInfo(BaseModel):
    """Resolved recipient with metadata needed for notification creation."""

    user_id: str
    external_id: str
    email: str
    display_name: str | None = None
    role: str = "staff"


class AdminRecipientInfo(BaseModel):
    """Resolved platform admin recipient."""

    admin_id: str
    email: str
    display_name: str | None = None


class RenderedNotification(BaseModel):
    """Rendered in-app notification content."""

    title: str
    body: str | None = None
    cta_url: str | None = None


class RenderedEmail(BaseModel):
    """Rendered email content."""

    subject: str
    html_body: str
