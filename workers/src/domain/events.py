from __future__ import annotations

from dataclasses import dataclass


@dataclass
class PubSubMessage:
    invoice_id: str
    org_id: str
    attempt: int = 1
    source: str = "web_upload"
