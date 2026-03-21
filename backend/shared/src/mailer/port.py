"""Email sending port — defines the protocol and data types for email delivery.

Any feature that needs to send emails imports from here.
Concrete adapters (Brevo, console, etc.) implement ``EmailSenderPort``.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class EmailMessage:
    """A single outbound email."""

    to_email: str
    to_name: str | None
    subject: str
    html_content: str
    reply_to: str | None = None


@dataclass(frozen=True)
class EmailSendResult:
    """Result returned by an email sender after attempting delivery."""

    provider_message_id: str | None
    provider: str


class EmailSenderPort(Protocol):
    """Protocol for email sending adapters."""

    async def send(self, message: EmailMessage) -> EmailSendResult: ...
