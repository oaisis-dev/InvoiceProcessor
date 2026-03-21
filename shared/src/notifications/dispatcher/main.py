"""Notification dispatcher — FastAPI service for fan-out of activity events.

Receives Pub/Sub push messages containing activity_event_id, resolves recipients,
creates user/admin notifications, and sends emails.

Endpoints:
  POST /dispatch   — Pub/Sub push (one event per request)
  POST /reconcile  — Cloud Scheduler (picks up stale events)
  GET  /health     — health check
"""

from __future__ import annotations

import base64
import json
import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import Response

from shared.db import SupabaseClientManager

from mailer.console_sender import ConsoleEmailSender
from mailer.port import EmailMessage, EmailSenderPort
from notifications.dispatcher.models import AdminRecipientInfo, RecipientInfo
from notifications.dispatcher.preference_filter import PreferenceFilter
from notifications.dispatcher.recipient_resolver import RecipientResolver
from notifications.dispatcher.template_renderer import render_email, render_inapp
from notifications.repositories.activity_event_repo import ActivityEventRepository
from notifications.repositories.admin_notification_repo import AdminNotificationRepository
from notifications.repositories.user_notification_repo import UserNotificationRepository
from notifications.types import NotificationPolicy

logger = logging.getLogger(__name__)

# Maximum number of stale events to process per reconciliation run
_RECONCILE_BATCH_LIMIT = 100


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Initialize dispatcher dependencies on startup."""
    url = os.environ["SUPABASE_URL"]
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    db = SupabaseClientManager(url, key)

    app.state.db = db
    app.state.event_repo = ActivityEventRepository(db)
    app.state.user_notification_repo = UserNotificationRepository(db)
    app.state.admin_notification_repo = AdminNotificationRepository(db)
    app.state.recipient_resolver = RecipientResolver(db)
    app.state.preference_filter = PreferenceFilter(db)
    app.state.app_url = os.environ.get("APP_URL", "")

    # Email sender — use Brevo in production, console in dev
    email_provider = os.environ.get("EMAIL_PROVIDER", "console")
    if email_provider == "brevo":
        from mailer.brevo_sender import BrevoEmailSender

        app.state.email_sender = BrevoEmailSender(
            api_key=os.environ["BREVO_API_KEY"],
            sender_email=os.environ["BREVO_SENDER_EMAIL"],
            sender_name=os.environ.get("BREVO_SENDER_NAME", "Invoice Intelligence"),
        )
    else:
        app.state.email_sender = ConsoleEmailSender()

    logger.info("Dispatcher started (email_provider=%s)", email_provider)
    yield


app = FastAPI(title="Notification Dispatcher", version="0.1.0", lifespan=lifespan)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/dispatch")
async def dispatch(request: Request) -> Response:
    """Handle Pub/Sub push messages for notification dispatch.

    Pub/Sub envelope: { "message": { "data": "<base64 JSON>", ... } }
    Returns 200 for permanent failures (acks), 500 for transient (retries).
    """
    try:
        envelope = await request.json()
        message_data = envelope.get("message", {}).get("data", "")

        if not message_data:
            logger.error("No message data in Pub/Sub envelope")
            return Response(status_code=200, content="No message data")

        decoded = base64.b64decode(message_data).decode("utf-8")
        payload = json.loads(decoded)
        event_id = payload.get("activity_event_id")

        if not event_id:
            logger.error("Missing activity_event_id in dispatch message")
            return Response(status_code=200, content="Missing event_id")

        await _dispatch_event(request.app, event_id)
        return Response(status_code=200, content="OK")

    except Exception as exc:
        logger.error("Dispatch error: %s", exc, exc_info=True)
        # Ack to prevent infinite retry — reconciler will pick up stale events
        return Response(status_code=200, content="Internal error")


@app.post("/reconcile")
async def reconcile(request: Request) -> dict[str, Any]:
    """Pick up stale pending/processing events and re-dispatch.

    Called by Cloud Scheduler every 2 minutes. Processes up to
    _RECONCILE_BATCH_LIMIT events per run to stay within timeout.
    """
    event_repo: ActivityEventRepository = request.app.state.event_repo
    stale_events = event_repo.list_stale(older_than_minutes=2)

    dispatched = 0
    failed = 0

    for event in stale_events[:_RECONCILE_BATCH_LIMIT]:
        try:
            await _dispatch_event(request.app, event["id"])
            dispatched += 1
        except Exception as exc:
            logger.error("Reconcile failed for event %s: %s", event["id"], exc)
            failed += 1

    logger.info("Reconcile complete: dispatched=%d, failed=%d", dispatched, failed)
    return {"dispatched": dispatched, "failed": failed, "total_stale": len(stale_events)}


# ---------------------------------------------------------------------------
# Core dispatch logic
# ---------------------------------------------------------------------------


async def _dispatch_event(app: FastAPI, event_id: str) -> None:
    """Dispatch a single activity event — resolve, filter, render, insert, email."""
    event_repo: ActivityEventRepository = app.state.event_repo
    user_notif_repo: UserNotificationRepository = app.state.user_notification_repo
    admin_notif_repo: AdminNotificationRepository = app.state.admin_notification_repo
    resolver: RecipientResolver = app.state.recipient_resolver
    pref_filter: PreferenceFilter = app.state.preference_filter
    email_sender: EmailSenderPort = app.state.email_sender
    app_url: str = app.state.app_url

    # 1. Fetch event
    event = event_repo.get_by_id(event_id)
    if not event:
        logger.warning("Event not found: %s", event_id)
        return

    # 2. CAS claim
    if not event_repo.claim_pending(event_id):
        logger.info("Event already claimed: %s", event_id)
        return

    try:
        event_type = event["event_type"]
        category = event["category"]
        severity = event["severity"]
        org_id = event.get("org_id")
        resource_id = event.get("resource_id")
        payload = event.get("payload") or {}
        policy = event["notification_policy"]

        if policy == NotificationPolicy.platform_admins:
            # Platform admin notifications
            admins = resolver.resolve_admins(event)
            if admins:
                _insert_admin_notifications(
                    admin_notif_repo, event_id, admins,
                    event_type, category, severity, payload, resource_id,
                )
                await _send_admin_emails(
                    email_sender, admins,
                    event_type, payload, resource_id, app_url,
                )
        else:
            # Org-level user notifications
            recipients = resolver.resolve(event)
            if recipients and org_id:
                # Filter for in-app
                inapp_recipients = pref_filter.filter_for_inapp(
                    recipients, org_id, category, severity
                )
                if inapp_recipients:
                    _insert_user_notifications(
                        user_notif_repo, event_id, org_id, inapp_recipients,
                        event_type, category, severity, payload, resource_id,
                    )

                # Filter for email
                email_recipients = pref_filter.filter_for_email(
                    recipients, org_id, category, severity
                )
                if email_recipients:
                    await _send_user_emails(
                        email_sender, email_recipients,
                        event_type, payload, resource_id, app_url,
                    )

        event_repo.mark_dispatched(event_id)
        logger.info("Dispatched event %s (%s)", event_id, event_type)

    except Exception as exc:
        error_msg = str(exc)[:500]
        event_repo.mark_failed(event_id, error_msg)
        logger.error("Failed to dispatch event %s: %s", event_id, exc, exc_info=True)
        raise


def _insert_user_notifications(
    repo: UserNotificationRepository,
    event_id: str,
    org_id: str,
    recipients: list[RecipientInfo],
    event_type: str,
    category: str,
    severity: str,
    payload: dict[str, Any],
    resource_id: str | None,
) -> None:
    """Render and batch-insert user notifications."""
    rendered = render_inapp(event_type, payload, resource_id)
    rows = [
        {
            "activity_event_id": event_id,
            "org_id": org_id,
            "recipient_user_id": r.user_id,
            "recipient_external_id": r.external_id,
            "category": category,
            "severity": severity,
            "title": rendered.title,
            "body": rendered.body,
            "cta_url": rendered.cta_url,
        }
        for r in recipients
    ]
    repo.insert_batch(rows)
    logger.debug("Inserted %d user notifications for event %s", len(rows), event_id)


def _insert_admin_notifications(
    repo: AdminNotificationRepository,
    event_id: str,
    admins: list[AdminRecipientInfo],
    event_type: str,
    category: str,
    severity: str,
    payload: dict[str, Any],
    resource_id: str | None,
) -> None:
    """Render and batch-insert admin notifications."""
    rendered = render_inapp(event_type, payload, resource_id)
    rows = [
        {
            "activity_event_id": event_id,
            "admin_id": a.admin_id,
            "category": category,
            "severity": severity,
            "title": rendered.title,
            "body": rendered.body,
            "cta_url": rendered.cta_url,
        }
        for a in admins
    ]
    repo.insert_batch(rows)
    logger.debug("Inserted %d admin notifications for event %s", len(rows), event_id)


async def _send_user_emails(
    sender: EmailSenderPort,
    recipients: list[RecipientInfo],
    event_type: str,
    payload: dict[str, Any],
    resource_id: str | None,
    app_url: str,
) -> None:
    """Send notification emails to org users. Failures are logged but don't block."""
    rendered = render_email(event_type, payload, resource_id, app_url=app_url)
    for r in recipients:
        try:
            await sender.send(
                EmailMessage(
                    to_email=r.email,
                    to_name=r.display_name,
                    subject=rendered.subject,
                    html_content=rendered.html_body,
                )
            )
        except Exception as exc:
            logger.error("Email send failed for %s: %s", r.email, exc)


async def _send_admin_emails(
    sender: EmailSenderPort,
    admins: list[AdminRecipientInfo],
    event_type: str,
    payload: dict[str, Any],
    resource_id: str | None,
    app_url: str,
) -> None:
    """Send notification emails to platform admins. Failures are logged but don't block."""
    rendered = render_email(event_type, payload, resource_id, app_url=app_url)
    for a in admins:
        try:
            await sender.send(
                EmailMessage(
                    to_email=a.email,
                    to_name=a.display_name,
                    subject=rendered.subject,
                    html_content=rendered.html_body,
                )
            )
        except Exception as exc:
            logger.error("Admin email send failed for %s: %s", a.email, exc)
