"""Template rendering — maps event types to notification content.

Produces in-app notification text (title/body/cta_url) and email content
(subject/html_body) for each activity event type.
"""

from __future__ import annotations

import html
import logging
from typing import Any

from notifications.dispatcher.models import RenderedEmail, RenderedNotification
from notifications.types import ActivityEventType

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# CTA URL patterns — relative paths resolved by the frontend
# ---------------------------------------------------------------------------
_INVOICE_CTA = "/invoices/{invoice_id}/review"
_SETTINGS_CTA = "/settings"
_MEMBERS_CTA = "/settings/members"

# ---------------------------------------------------------------------------
# In-app notification templates
# {key} placeholders are filled from event payload + metadata
# ---------------------------------------------------------------------------
_INAPP_TEMPLATES: dict[str, dict[str, str | None]] = {
    # -- Invoice events --
    ActivityEventType.invoice_upload_batch_started: {
        "title": "Upload started",
        "body": "{count} invoice(s) queued for processing",
        "cta_url": None,
    },
    ActivityEventType.invoice_ready_for_review: {
        "title": "Invoice ready for review",
        "body": "{vendor_name} — ${total}",
        "cta_url": _INVOICE_CTA,
    },
    ActivityEventType.invoice_processing_failed: {
        "title": "Invoice processing failed",
        "body": "{error_summary}",
        "cta_url": _INVOICE_CTA,
    },
    ActivityEventType.invoice_needs_attention: {
        "title": "Invoice needs attention",
        "body": "{vendor_name} — validation issues found",
        "cta_url": _INVOICE_CTA,
    },
    ActivityEventType.invoice_approved: {
        "title": "Invoice approved",
        "body": "{vendor_name} — ${total}",
        "cta_url": _INVOICE_CTA,
    },
    ActivityEventType.invoice_exported: {
        "title": "Invoice exported",
        "body": "{vendor_name} exported to {export_target}",
        "cta_url": _INVOICE_CTA,
    },
    ActivityEventType.invoice_retry_requested: {
        "title": "Invoice retry requested",
        "body": "Reprocessing {vendor_name}",
        "cta_url": _INVOICE_CTA,
    },
    ActivityEventType.invoice_corrected: {
        "title": "Invoice corrected",
        "body": "{vendor_name} — corrections saved",
        "cta_url": _INVOICE_CTA,
    },
    ActivityEventType.invoice_deleted: {
        "title": "Invoice deleted",
        "body": "{vendor_name} was removed",
        "cta_url": None,
    },
    # -- Member events --
    ActivityEventType.member_invite_accepted: {
        "title": "New team member",
        "body": "{member_email} joined the workspace",
        "cta_url": _MEMBERS_CTA,
    },
    ActivityEventType.member_invite_declined: {
        "title": "Invite declined",
        "body": "{member_email} declined the invitation",
        "cta_url": _MEMBERS_CTA,
    },
    ActivityEventType.member_role_changed: {
        "title": "Member role updated",
        "body": "{member_email} is now {new_role}",
        "cta_url": _MEMBERS_CTA,
    },
    ActivityEventType.member_deactivated: {
        "title": "Member deactivated",
        "body": "{member_email} was removed from the workspace",
        "cta_url": _MEMBERS_CTA,
    },
    # -- Email inbox events --
    ActivityEventType.email_inbox_verification_failed: {
        "title": "Email inbox verification failed",
        "body": "Could not verify {inbox_email}",
        "cta_url": _SETTINGS_CTA,
    },
    ActivityEventType.email_inbox_auto_paused: {
        "title": "Email inbox paused",
        "body": "{inbox_email} was auto-paused due to errors",
        "cta_url": _SETTINGS_CTA,
    },
    ActivityEventType.email_inbox_disconnected: {
        "title": "Email inbox disconnected",
        "body": "{inbox_email} lost connection",
        "cta_url": _SETTINGS_CTA,
    },
    # -- System events --
    ActivityEventType.system_config_updated: {
        "title": "System configuration updated",
        "body": "{config_area} settings were changed",
        "cta_url": _SETTINGS_CTA,
    },
    # -- Platform events (admin inbox) --
    ActivityEventType.platform_user_signup: {
        "title": "New user signup",
        "body": "{user_email} created an account",
        "cta_url": "/organizations/{org_id}",
    },
    ActivityEventType.platform_org_created: {
        "title": "New organization created",
        "body": "{org_name} workspace created by {user_email}",
        "cta_url": "/organizations/{org_id}",
    },
    ActivityEventType.platform_subscription_changed: {
        "title": "Subscription changed",
        "body": "{org_name} changed to {new_plan}",
        "cta_url": "/organizations/{org_id}",
    },
}

# ---------------------------------------------------------------------------
# Email subject templates (reuses in-app title with prefix)
# ---------------------------------------------------------------------------
_EMAIL_SUBJECT_PREFIX = "[Invoice Intelligence] "


def render_inapp(
    event_type: str, payload: dict[str, Any], resource_id: str | None = None
) -> RenderedNotification:
    """Render in-app notification content for an event."""
    template = _INAPP_TEMPLATES.get(event_type)
    if not template:
        logger.warning("No in-app template for event type: %s", event_type)
        return RenderedNotification(title=event_type, body=None, cta_url=None)

    # Build substitution context from payload + resource_id
    ctx = dict(payload)
    if resource_id:
        ctx.setdefault("invoice_id", resource_id)

    title = _safe_format(str(template["title"]), ctx)
    body = _safe_format(str(template["body"]), ctx) if template.get("body") else None
    cta_url = _safe_format(str(template["cta_url"]), ctx) if template.get("cta_url") else None

    return RenderedNotification(title=title, body=body, cta_url=cta_url)


def render_email(
    event_type: str,
    payload: dict[str, Any],
    resource_id: str | None = None,
    app_url: str = "",
) -> RenderedEmail:
    """Render email content for an event.

    Uses the in-app template for subject/body and wraps in a minimal HTML layout.
    """
    inapp = render_inapp(event_type, payload, resource_id)

    subject = f"{_EMAIL_SUBJECT_PREFIX}{inapp.title}"
    body_text = inapp.body or inapp.title

    html_body = _wrap_html(inapp.title, body_text, inapp.cta_url, app_url)

    return RenderedEmail(subject=subject, html_body=html_body)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _safe_format(template: str, ctx: dict[str, Any]) -> str:
    """Format a template string, leaving unknown placeholders as-is."""
    try:
        return template.format_map(_SafeDict(ctx))
    except Exception:
        return template


class _SafeDict(dict[str, Any]):
    """Dict subclass that returns the key placeholder for missing keys."""

    def __missing__(self, key: str) -> str:
        return f"{{{key}}}"


def _wrap_html(title: str, body: str, cta_url: str | None, app_url: str = "") -> str:
    """Wrap notification content in a minimal responsive HTML email template."""
    # Escape user-provided content to prevent XSS in email clients
    title = html.escape(title)
    body = html.escape(body)

    cta_section = ""
    if cta_url:
        full_url = html.escape(f"{app_url}{cta_url}")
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
