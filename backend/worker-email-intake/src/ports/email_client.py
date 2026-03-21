from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Protocol


@dataclass
class EmailAttachment:
    filename: str
    content: bytes


@dataclass
class InvoiceEmail:
    message_id: str
    from_email: str
    subject: str
    uid: str
    attachments: list[EmailAttachment] = field(default_factory=list)


class EmailClient(Protocol):
    def connect(self) -> None: ...

    def fetch_invoice_emails(
        self, subject_keywords: Sequence[str], since_days: int
    ) -> list[InvoiceEmail]: ...

    def mark_as_read(self, uid: str) -> bool: ...

    def send_reply(self, to: str, subject: str, body: str) -> None: ...

    def disconnect(self) -> None: ...
