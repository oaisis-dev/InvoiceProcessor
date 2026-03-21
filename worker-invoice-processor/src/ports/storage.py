from __future__ import annotations

from typing import Protocol


class FileStorage(Protocol):
    async def download(self, stored_path: str) -> bytes: ...

    async def upload(self, path: str, data: bytes, content_type: str) -> str: ...
