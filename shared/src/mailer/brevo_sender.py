"""Brevo (formerly Sendinblue) email sender adapter.

Uses the Brevo transactional email API via ``sib-api-v3-sdk``.
"""

from __future__ import annotations

import asyncio
import logging

import sib_api_v3_sdk  # type: ignore[import-not-found,import-untyped]
from sib_api_v3_sdk.rest import ApiException  # type: ignore[import-not-found,import-untyped]

from mailer.port import EmailMessage, EmailSendResult

logger = logging.getLogger(__name__)


class BrevoEmailSender:
    """Sends transactional emails via the Brevo API."""

    def __init__(
        self,
        api_key: str,
        sender_email: str,
        sender_name: str = "Invoice Intelligence",
    ) -> None:
        configuration = sib_api_v3_sdk.Configuration()
        configuration.api_key["api-key"] = api_key
        self._api = sib_api_v3_sdk.TransactionalEmailsApi(
            sib_api_v3_sdk.ApiClient(configuration)
        )
        self._sender_email = sender_email
        self._sender_name = sender_name

    async def send(self, message: EmailMessage) -> EmailSendResult:
        """Send an email via Brevo."""
        return await asyncio.to_thread(self._send_sync, message)

    def _send_sync(self, message: EmailMessage) -> EmailSendResult:
        email = sib_api_v3_sdk.SendSmtpEmail(
            sender={"email": self._sender_email, "name": self._sender_name},
            to=[{"email": message.to_email, "name": message.to_name or message.to_email}],
            subject=message.subject,
            html_content=message.html_content,
        )
        if message.reply_to:
            email.reply_to = {"email": message.reply_to}

        try:
            result = self._api.send_transac_email(email)
            message_id: str = result.message_id
            logger.info("Brevo email sent: %s → %s", message_id, message.to_email)
            return EmailSendResult(provider_message_id=message_id, provider="brevo")
        except ApiException as exc:
            logger.error("Brevo API error sending to %s: %s", message.to_email, exc)
            raise
