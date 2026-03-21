"""Console email sender — logs emails to stdout for dev/test environments."""

from __future__ import annotations

import logging

from mailer.port import EmailMessage, EmailSendResult

logger = logging.getLogger(__name__)


class ConsoleEmailSender:
    """Logs email content instead of sending. Useful for local dev and tests."""

    async def send(self, message: EmailMessage) -> EmailSendResult:
        logger.info(
            "Console email → %s | Subject: %s | Body length: %d",
            message.to_email,
            message.subject,
            len(message.html_content),
        )
        return EmailSendResult(provider_message_id=None, provider="console")
