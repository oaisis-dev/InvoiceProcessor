"""Per-request context — wide event accumulator using contextvars."""

from __future__ import annotations

import uuid
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any

_request_ctx: ContextVar[RequestContext | None] = ContextVar("request_ctx", default=None)


@dataclass
class RequestContext:
    """Accumulates wide-event fields throughout a request lifecycle."""

    # High cardinality (essential for debugging)
    request_id: str = field(default_factory=lambda: str(uuid.uuid4())[:12])
    trace_id: str | None = None
    user_id: str | None = None
    session_id: str | None = None

    # Request info
    method: str | None = None
    endpoint: str | None = None
    status_code: int | None = None
    duration_ms: int | None = None

    # OCR-specific dimensions
    file_path: str | None = None
    strategy: str | None = None
    page_count: int | None = None
    tables_found: int | None = None
    elements_parsed: int | None = None
    passes_used: int | None = None
    quality_score: int | None = None

    # Error details
    error: dict[str, Any] | None = None

    @classmethod
    def current(cls) -> RequestContext | None:
        return _request_ctx.get()

    @classmethod
    def init(cls, **kwargs: Any) -> RequestContext:
        ctx = cls(**kwargs)
        _request_ctx.set(ctx)
        return ctx

    @classmethod
    def bind(cls, **kwargs: Any) -> None:
        ctx = _request_ctx.get()
        if ctx is None:
            return
        for key, value in kwargs.items():
            if hasattr(ctx, key):
                setattr(ctx, key, value)

    def to_dict(self) -> dict[str, Any]:
        """Return non-None fields as a flat dict, high-cardinality first."""
        out: dict[str, Any] = {}
        for key in (
            # High cardinality — essential
            "request_id", "trace_id", "user_id", "session_id",
            # Request
            "method", "endpoint", "status_code", "duration_ms",
            # OCR dimensions
            "file_path", "strategy", "page_count", "tables_found",
            "elements_parsed", "passes_used", "quality_score",
        ):
            val = getattr(self, key, None)
            if val is not None:
                out[key] = val
        if self.error:
            out["error"] = self.error
        return out
