from __future__ import annotations

from typing import Protocol

from src.domain.events import PubSubMessage


class MessagePublisher(Protocol):
    async def publish(self, message: PubSubMessage) -> str: ...
