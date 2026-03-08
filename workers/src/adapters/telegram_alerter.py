"""Telegram alerter for webhook failure notifications."""

from __future__ import annotations

import asyncio
from typing import Any

import httpx

from src.utils.logging import get_logger

logger = get_logger(__name__)

_TELEGRAM_API = "https://api.telegram.org"
_SEND_TIMEOUT = 10.0


class TelegramAlerter:
    """Send webhook failure alerts to a Telegram chat."""

    def __init__(
        self,
        bot_token: str,
        chat_id: str,
        *,
        enabled: bool = True,
    ) -> None:
        self._bot_token = bot_token
        self._chat_id = chat_id
        self._enabled = enabled

    @property
    def enabled(self) -> bool:
        """Whether alerting is active (token + chat_id configured and flag on)."""
        return self._enabled and bool(self._bot_token) and bool(self._chat_id)

    async def send_webhook_failure_alert(
        self,
        *,
        webhook_type: str,
        error_message: str,
        payload_summary: str = "",
    ) -> bool:
        """Send a formatted alert for a webhook failure.

        Returns True if the message was sent successfully, False otherwise.
        """
        if not self.enabled:
            logger.debug("Telegram alerting disabled — skipping alert")
            return False

        text = _format_alert(
            webhook_type=webhook_type,
            error_message=error_message,
            payload_summary=payload_summary,
        )
        return await self._send_message(text)

    async def send_health_alert(self, *, service: str, detail: str) -> bool:
        """Send a health-check failure alert."""
        if not self.enabled:
            return False

        text = (
            f"\u26a0\ufe0f *Health Alert*\n\n"
            f"*Service:* `{_escape_md(service)}`\n"
            f"*Detail:* {_escape_md(detail)}"
        )
        return await self._send_message(text)

    async def _send_message(self, text: str) -> bool:
        """Post a message via Telegram Bot API."""
        url = f"{_TELEGRAM_API}/bot{self._bot_token}/sendMessage"
        body: dict[str, Any] = {
            "chat_id": self._chat_id,
            "text": text,
            "parse_mode": "MarkdownV2",
            "disable_web_page_preview": True,
        }

        try:
            async with httpx.AsyncClient(timeout=_SEND_TIMEOUT) as client:
                resp = await client.post(url, json=body)
                if resp.status_code == 200:
                    logger.info("Telegram alert sent to chat %s", self._chat_id)
                    return True
                logger.warning(
                    "Telegram API returned %d: %s", resp.status_code, resp.text
                )
                return False
        except (httpx.HTTPError, asyncio.TimeoutError) as exc:
            logger.warning("Failed to send Telegram alert: %s", exc)
            return False


def _format_alert(
    *,
    webhook_type: str,
    error_message: str,
    payload_summary: str,
) -> str:
    """Build a MarkdownV2-formatted alert message."""
    lines = [
        "\U0001f6a8 *Webhook Failure Alert*",
        "",
        f"*Type:* `{_escape_md(webhook_type)}`",
        f"*Error:* {_escape_md(error_message)}",
    ]
    if payload_summary:
        # Truncate long payloads
        summary = payload_summary[:500]
        lines.append(f"*Payload:* `{_escape_md(summary)}`")
    return "\n".join(lines)


def _escape_md(text: str) -> str:
    """Escape Telegram MarkdownV2 special characters."""
    special = r"_*[]()~`>#+-=|{}.!\\"
    out: list[str] = []
    for ch in text:
        if ch in special:
            out.append(f"\\{ch}")
        else:
            out.append(ch)
    return "".join(out)
