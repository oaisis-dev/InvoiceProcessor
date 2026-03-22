"""Public contact form — POST /api/public/contact (no auth required)."""

from __future__ import annotations

import html
import logging
import re
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request
from mailer.port import EmailMessage
from pydantic import BaseModel

logger = logging.getLogger(__name__)

router = APIRouter()

_EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


class ContactFormBody(BaseModel):
    name: str
    business_name: str
    email: str
    message: str = ""
    demo_requested: bool = False


@router.post("/contact")
async def submit_contact(body: ContactFormBody, request: Request):
    """Accept a public contact form submission, persist it, and send a notification email."""
    container = request.app.state.container

    # Validate / sanitize
    name = body.name.strip()[:200]
    business_name = body.business_name.strip()[:200]
    email = body.email.strip().lower()
    message = body.message.strip()[:5000] if body.message else None

    if not name or not business_name:
        raise HTTPException(status_code=400, detail="Name and business name are required.")

    if not _EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    # Persist to database
    contact_repo = container.admin.contact_request
    record = contact_repo.create(
        name=name,
        email=email,
        message=message,
        business_name=business_name,
        demo_requested=body.demo_requested,
    )

    # Send notification email (best-effort — don't fail the request)
    try:
        settings_repo = container.admin.platform_settings
        setting = settings_repo.get_by_key("contact_notification_email")
        recipient_email: str | None = None
        if setting and setting.get("value"):
            val = setting["value"]
            # JSONB string values are stored with quotes, plain strings need no stripping
            recipient_email = val.strip('"') if isinstance(val, str) else str(val)

        if recipient_email:
            subject = (
                f"Demo Request from {name} at {business_name}"
                if body.demo_requested
                else f"Contact from {name} at {business_name}"
            )
            html_content = _build_contact_email_html(
                name, business_name, email, message, body.demo_requested
            )
            await container.email_sender.send(
                EmailMessage(
                    to_email=recipient_email,
                    to_name=None,
                    subject=subject,
                    html_content=html_content,
                    reply_to=email,
                )
            )
    except Exception:
        logger.exception("Failed to send contact notification email")

    return {"ok": True, "id": record.get("id")}


def _build_contact_email_html(
    name: str,
    business_name: str,
    email: str,
    message: str | None,
    demo_requested: bool,
) -> str:
    """Build a simple HTML email body for a contact form notification."""
    safe_name = html.escape(name)
    safe_biz = html.escape(business_name)
    safe_email = html.escape(email)
    safe_msg = html.escape(message) if message else "<em>No message provided</em>"
    demo_label = "Yes" if demo_requested else "No"
    timestamp = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")

    return f"""\
<html>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 0;">
<tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0"
       style="background:#ffffff;border-radius:8px;padding:32px;border:1px solid #e4e4e7;">
<tr><td>
  <h2 style="margin:0 0 16px;color:#18181b;">New Contact Form Submission</h2>
  <table width="100%" cellpadding="6" cellspacing="0" style="color:#18181b;font-size:14px;">
    <tr><td style="font-weight:bold;width:140px;">Name</td><td>{safe_name}</td></tr>
    <tr><td style="font-weight:bold;">Business</td><td>{safe_biz}</td></tr>
    <tr><td style="font-weight:bold;">Email</td>
        <td><a href="mailto:{safe_email}" style="color:#2563eb;">{safe_email}</a></td></tr>
    <tr><td style="font-weight:bold;">Demo Requested</td><td>{demo_label}</td></tr>
    <tr><td style="font-weight:bold;">Message</td><td>{safe_msg}</td></tr>
  </table>
  <hr style="margin:24px 0;border:none;border-top:1px solid #e4e4e7;" />
  <p style="margin:0;font-size:12px;color:#71717a;">
    Submitted at {timestamp} &middot; Invoice Intelligence
  </p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>"""
