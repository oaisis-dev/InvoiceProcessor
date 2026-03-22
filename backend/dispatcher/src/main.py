"""Notification dispatcher — FastAPI service for fan-out of activity events.

Receives Pub/Sub push messages containing activity_event_id, resolves recipients,
creates user/admin notifications, and sends emails.

Endpoints:
  POST /dispatch   — Pub/Sub push (one event per request)
  POST /reconcile  — Cloud Scheduler (picks up stale events + retries failed emails)
  GET  /health     — health check
"""

from __future__ import annotations

import base64
import json
import logging
import os
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import Response
from mailer.console_sender import ConsoleEmailSender
from mailer.port import EmailMessage, EmailSenderPort
from notifications.repositories.activity_event_repo import ActivityEventRepository
from notifications.repositories.admin_notification_repo import AdminNotificationRepository
from notifications.repositories.delivery_repo import DeliveryRepository
from notifications.repositories.user_notification_repo import UserNotificationRepository
from notifications.types import NotificationPolicy
from shared.db import SupabaseClientManager

from src.cooldown import CooldownChecker
from src.models import AdminRecipientInfo, RecipientInfo
from src.preference_filter import PreferenceFilter
from src.recipient_resolver import RecipientResolver
from src.template_renderer import render_email, render_inapp

logger = logging.getLogger(__name__)

# Maximum number of stale events to process per reconciliation run
_RECONCILE_BATCH_LIMIT = 100
# Maximum number of failed email deliveries to retry per reconciliation run
_DELIVERY_RETRY_LIMIT = 50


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
    app.state.delivery_repo = DeliveryRepository(db)
    app.state.recipient_resolver = RecipientResolver(db)
    app.state.preference_filter = PreferenceFilter(db)
    app.state.cooldown_checker = CooldownChecker(db)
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
            logger.error("dispatch.no_message_data")
            return Response(status_code=200, content="No message data")

        decoded = base64.b64decode(message_data).decode("utf-8")
        payload = json.loads(decoded)
        event_id = payload.get("activity_event_id")

        if not event_id:
            logger.error("dispatch.missing_event_id")
            return Response(status_code=200, content="Missing event_id")

        await _dispatch_event(request.app, event_id)
        return Response(status_code=200, content="OK")

    except Exception as exc:
        logger.error("dispatch.envelope_error error=%s", exc, exc_info=True)
        # Ack to prevent infinite retry — reconciler will pick up stale events
        return Response(status_code=200, content="Internal error")


@app.post("/reconcile")
async def reconcile(request: Request) -> dict[str, Any]:
    """Pick up stale events and retry failed email deliveries.

    Called by Cloud Scheduler every 2 minutes. Two passes:
    1. Re-dispatch stale pending/processing events
    2. Retry failed email deliveries (max 3 retries, within 1 hour)
    """
    start = time.monotonic()
    event_repo: ActivityEventRepository = request.app.state.event_repo
    delivery_repo: DeliveryRepository = request.app.state.delivery_repo
    email_sender: EmailSenderPort = request.app.state.email_sender

    # --- Pass 1: stale events ---
    stale_events = event_repo.list_stale(older_than_minutes=2)
    events_dispatched = 0
    events_failed = 0

    for event in stale_events[:_RECONCILE_BATCH_LIMIT]:
        try:
            await _dispatch_event(request.app, event["id"])
            events_dispatched += 1
        except Exception as exc:
            logger.error("Reconcile failed for event %s: %s", event["id"], exc)
            events_failed += 1

    # --- Pass 2: failed email deliveries ---
    retriable = delivery_repo.list_retriable(
        max_retries=3, max_age_hours=1, limit=_DELIVERY_RETRY_LIMIT
    )
    emails_retried = 0
    emails_failed = 0

    for delivery in retriable:
        delivery_id = delivery["id"]
        try:
            # Look up the notification to get recipient email + content
            notif = _load_notification_for_delivery(request.app, delivery)
            if not notif:
                logger.warning("No notification found for delivery %s, skipping", delivery_id)
                continue

            await email_sender.send(
                EmailMessage(
                    to_email=notif["email"],
                    to_name=notif.get("display_name"),
                    subject=notif["subject"],
                    html_content=notif["html_content"],
                )
            )
            delivery_repo.mark_sent(delivery_id, provider_message_id=None)
            emails_retried += 1
        except Exception as exc:
            logger.error("Email retry failed for delivery %s: %s", delivery_id, exc)
            delivery_repo.mark_failed(delivery_id, str(exc)[:500])
            emails_failed += 1

    elapsed_ms = int((time.monotonic() - start) * 1000)
    logger.info(
        "Reconcile complete: events_dispatched=%d, events_failed=%d, "
        "emails_retried=%d, emails_failed=%d, total_stale=%d, "
        "total_retriable=%d, elapsed_ms=%d",
        events_dispatched, events_failed, emails_retried, emails_failed,
        len(stale_events), len(retriable), elapsed_ms,
    )
    return {
        "events_dispatched": events_dispatched,
        "events_failed": events_failed,
        "emails_retried": emails_retried,
        "emails_failed": emails_failed,
        "total_stale": len(stale_events),
        "total_retriable": len(retriable),
        "elapsed_ms": elapsed_ms,
    }


# ---------------------------------------------------------------------------
# Core dispatch logic
# ---------------------------------------------------------------------------


async def _dispatch_event(app: FastAPI, event_id: str) -> None:
    """Dispatch a single activity event — resolve, filter, render, insert, email."""
    start = time.monotonic()
    event_repo: ActivityEventRepository = app.state.event_repo
    user_notif_repo: UserNotificationRepository = app.state.user_notification_repo
    admin_notif_repo: AdminNotificationRepository = app.state.admin_notification_repo
    delivery_repo: DeliveryRepository = app.state.delivery_repo
    resolver: RecipientResolver = app.state.recipient_resolver
    pref_filter: PreferenceFilter = app.state.preference_filter
    cooldown: CooldownChecker = app.state.cooldown_checker
    email_sender: EmailSenderPort = app.state.email_sender
    app_url: str = app.state.app_url

    # 1. Fetch event
    event = event_repo.get_by_id(event_id)
    if not event:
        logger.warning("dispatch.event_not_found event_id=%s", event_id)
        return

    # 2. CAS claim
    if not event_repo.claim_pending(event_id):
        logger.info("dispatch.already_claimed event_id=%s", event_id)
        return

    try:
        event_type = event["event_type"]
        category = event["category"]
        severity = event["severity"]
        org_id = event.get("org_id")
        resource_id = event.get("resource_id")
        payload = event.get("payload") or {}
        policy = event["notification_policy"]

        # 3. Audit-only events (none policy) — skip notification dispatch
        if policy == NotificationPolicy.none:
            event_repo.mark_skipped(event_id)
            logger.info(
                "dispatch.audit_only event_id=%s event_type=%s",
                event_id, event_type,
            )
            return

        # 4. Cooldown check
        if cooldown.should_suppress(event):
            event_repo.mark_skipped(event_id)
            logger.info(
                "dispatch.cooldown_suppressed event_id=%s event_type=%s "
                "resource_id=%s",
                event_id, event_type, resource_id,
            )
            return

        inapp_count = 0
        email_count = 0
        email_errors = 0

        if policy == NotificationPolicy.platform_admins:
            # Platform admin notifications
            admins = resolver.resolve_admins(event)
            if admins:
                _insert_admin_notifications(
                    admin_notif_repo, event_id, admins,
                    event_type, category, severity, payload,
                    event.get("resource_type"), resource_id,
                )
                inapp_count = len(admins)
                sent, errors = await _send_admin_emails_tracked(
                    email_sender, delivery_repo, admin_notif_repo, admins,
                    event_id, event_type, category, payload,
                    event.get("resource_type"), resource_id, app_url,
                )
                email_count = sent
                email_errors = errors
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
                        event_type, category, severity, payload,
                        event.get("resource_type"), resource_id,
                    )
                    inapp_count = len(inapp_recipients)

                # Filter for email
                email_recipients = pref_filter.filter_for_email(
                    recipients, org_id, category, severity
                )
                if email_recipients:
                    sent, errors = await _send_user_emails_tracked(
                        email_sender, delivery_repo, user_notif_repo,
                        email_recipients, event_id,
                        event_type, category, payload,
                        event.get("resource_type"), resource_id, app_url,
                    )
                    email_count = sent
                    email_errors = errors

        event_repo.mark_dispatched(event_id)
        elapsed_ms = int((time.monotonic() - start) * 1000)
        logger.info(
            "dispatch.success event_id=%s event_type=%s category=%s "
            "severity=%s inapp_count=%d email_count=%d email_errors=%d "
            "elapsed_ms=%d",
            event_id, event_type, category, severity,
            inapp_count, email_count, email_errors, elapsed_ms,
        )

    except Exception as exc:
        error_msg = str(exc)[:500]
        event_repo.mark_failed(event_id, error_msg)
        elapsed_ms = int((time.monotonic() - start) * 1000)
        logger.error(
            "dispatch.failed event_id=%s event_type=%s error=%s elapsed_ms=%d",
            event_id, event_type, error_msg, elapsed_ms,
            exc_info=True,
        )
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
    resource_type: str | None,
    resource_id: str | None,
) -> None:
    """Render and batch-insert user notifications."""
    rendered = render_inapp(event_type, payload, resource_type, resource_id, category)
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
            "resource_type": resource_type,
            "resource_id": resource_id,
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
    resource_type: str | None,
    resource_id: str | None,
) -> None:
    """Render and batch-insert admin notifications."""
    rendered = render_inapp(event_type, payload, resource_type, resource_id, category)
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


async def _send_user_emails_tracked(
    sender: EmailSenderPort,
    delivery_repo: DeliveryRepository,
    notif_repo: UserNotificationRepository,
    recipients: list[RecipientInfo],
    event_id: str,
    event_type: str,
    category: str,
    payload: dict[str, Any],
    resource_type: str | None,
    resource_id: str | None,
    app_url: str,
) -> tuple[int, int]:
    """Send emails to org users with delivery tracking. Returns (sent, errors)."""
    rendered = render_email(
        event_type, payload, resource_type, resource_id, category, app_url=app_url,
    )
    sent = 0
    errors = 0

    for r in recipients:
        # Look up the user_notification_id for delivery tracking
        notif_id = notif_repo.find_id_by_event_and_user(event_id, r.user_id)
        delivery_id = None

        if notif_id:
            try:
                delivery_id = delivery_repo.insert(
                    user_notification_id=notif_id,
                    provider=sender.__class__.__name__,
                )
            except Exception as exc:
                logger.warning(
                    "dispatch.delivery_insert_failed user=%s error=%s", r.user_id, exc
                )

        try:
            result = await sender.send(
                EmailMessage(
                    to_email=r.email,
                    to_name=r.display_name,
                    subject=rendered.subject,
                    html_content=rendered.html_body,
                )
            )
            if delivery_id:
                delivery_repo.mark_sent(delivery_id, result.provider_message_id)
            sent += 1
        except Exception as exc:
            logger.error("dispatch.email_failed recipient=%s error=%s", r.email, exc)
            if delivery_id:
                delivery_repo.mark_failed(delivery_id, str(exc)[:500])
            errors += 1

    return sent, errors


async def _send_admin_emails_tracked(
    sender: EmailSenderPort,
    delivery_repo: DeliveryRepository,
    notif_repo: AdminNotificationRepository,
    admins: list[AdminRecipientInfo],
    event_id: str,
    event_type: str,
    category: str,
    payload: dict[str, Any],
    resource_type: str | None,
    resource_id: str | None,
    app_url: str,
) -> tuple[int, int]:
    """Send emails to platform admins with delivery tracking. Returns (sent, errors)."""
    rendered = render_email(
        event_type, payload, resource_type, resource_id, category, app_url=app_url,
    )
    sent = 0
    errors = 0

    for a in admins:
        notif_id = notif_repo.find_id_by_event_and_admin(event_id, a.admin_id)
        delivery_id = None

        if notif_id:
            try:
                delivery_id = delivery_repo.insert(
                    admin_notification_id=notif_id,
                    provider=sender.__class__.__name__,
                )
            except Exception as exc:
                logger.warning(
                    "dispatch.delivery_insert_failed admin=%s error=%s", a.admin_id, exc
                )

        try:
            result = await sender.send(
                EmailMessage(
                    to_email=a.email,
                    to_name=a.display_name,
                    subject=rendered.subject,
                    html_content=rendered.html_body,
                )
            )
            if delivery_id:
                delivery_repo.mark_sent(delivery_id, result.provider_message_id)
            sent += 1
        except Exception as exc:
            logger.error("dispatch.admin_email_failed recipient=%s error=%s", a.email, exc)
            if delivery_id:
                delivery_repo.mark_failed(delivery_id, str(exc)[:500])
            errors += 1

    return sent, errors


def _load_notification_for_delivery(
    app: FastAPI, delivery: dict[str, Any]
) -> dict[str, Any] | None:
    """Load recipient email + notification content for an email delivery retry.

    Returns dict with email, display_name, subject, html_content — or None.
    """
    user_notif_repo: UserNotificationRepository = app.state.user_notification_repo
    admin_notif_repo: AdminNotificationRepository = app.state.admin_notification_repo
    app_url: str = app.state.app_url

    user_notif_id = delivery.get("user_notification_id")
    admin_notif_id = delivery.get("admin_notification_id")

    if user_notif_id:
        notif = user_notif_repo.get_by_id(user_notif_id)
        if not notif:
            return None
        # Look up user email from the users table
        user = _load_user_email(app, notif["recipient_user_id"])
        if not user:
            return None
        return {
            "email": user["email"],
            "display_name": user.get("display_name"),
            "subject": f"[Invoice Intelligence] {notif['title']}",
            "html_content": _simple_email_html(
                notif["title"], notif.get("body", ""), notif.get("cta_url"), app_url
            ),
        }
    elif admin_notif_id:
        notif = admin_notif_repo.get_by_id(admin_notif_id)
        if not notif:
            return None
        admin = _load_admin_email(app, notif["admin_id"])
        if not admin:
            return None
        return {
            "email": admin["email"],
            "display_name": admin.get("display_name"),
            "subject": f"[Invoice Intelligence] {notif['title']}",
            "html_content": _simple_email_html(
                notif["title"], notif.get("body", ""), notif.get("cta_url"), app_url
            ),
        }

    return None


def _load_user_email(app: FastAPI, user_id: str) -> dict[str, Any] | None:
    """Load user email from users table."""
    db: SupabaseClientManager = app.state.db
    response = (
        db.client.table("users")
        .select("email, display_name")
        .eq("id", user_id)
        .maybe_single()
        .execute()
    )
    if response is None or not response.data:
        return None
    return response.data  # type: ignore[no-any-return]


def _load_admin_email(app: FastAPI, admin_id: str) -> dict[str, Any] | None:
    """Load admin email from platform_admins table."""
    db: SupabaseClientManager = app.state.db
    response = (
        db.client.table("platform_admins")
        .select("email, display_name")
        .eq("id", admin_id)
        .maybe_single()
        .execute()
    )
    if response is None or not response.data:
        return None
    return response.data  # type: ignore[no-any-return]


def _simple_email_html(
    title: str, body: str, cta_url: str | None, app_url: str
) -> str:
    """Re-render email HTML from stored notification data for retries."""
    import html as html_mod

    title = html_mod.escape(title)
    body = html_mod.escape(body)

    cta_section = ""
    if cta_url:
        full_url = html_mod.escape(f"{app_url}{cta_url}")
        cta_section = f"""
        <tr>
          <td style="padding: 16px 0 0 0;">
            <a href="{full_url}"
               style="display:inline-block;padding:10px 20px;
                      background-color:#18181b;color:#ffffff;
                      text-decoration:none;border-radius:6px;
                      font-size:14px;">
              View Details
            </a>
          </td>
        </tr>"""

    return f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,
  BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0"
             style="background:#ffffff;border-radius:8px;padding:32px;">
        <tr>
          <td style="font-size:18px;font-weight:600;color:#18181b;">{title}</td>
        </tr>
        <tr>
          <td style="padding:12px 0 0 0;font-size:14px;color:#52525b;line-height:1.5;">
            {body}
          </td>
        </tr>{cta_section}
        <tr>
          <td style="padding:24px 0 0 0;font-size:12px;color:#a1a1aa;">
            Invoice Intelligence
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>"""
