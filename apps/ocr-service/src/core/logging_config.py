"""Structured JSON logging — formatter, buffering handler, and setup."""

from __future__ import annotations

import json
import logging
import sys
from collections import deque
from datetime import UTC, datetime
from typing import Any

from src.core.request_context import RequestContext


class StructuredJsonFormatter(logging.Formatter):
    """Formats log records as single-line JSON with request context merged in."""

    def __init__(self, service_context: dict[str, Any]) -> None:
        super().__init__()
        self._service = service_context

    def format(self, record: logging.LogRecord) -> str:
        event: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }

        # Merge service context (static per process)
        event.update(self._service)

        # Merge request context if inside a request
        ctx = RequestContext.current()
        if ctx:
            event.update(ctx.to_dict())

        # Merge any extra fields passed via logger.info("msg", extra={...})
        for key in ("pass_number", "score", "field_name"):
            val = getattr(record, key, None)
            if val is not None:
                event[key] = val

        # Exception info
        if record.exc_info and record.exc_info[1]:
            event["exception"] = {
                "type": type(record.exc_info[1]).__name__,
                "message": str(record.exc_info[1]),
            }

        return json.dumps(event, default=str)


class BufferingHandler(logging.Handler):
    """Buffers log records per-request for tail sampling decisions.

    Records emitted outside a request context are flushed immediately.
    Records inside a request are buffered until flush_request() or drop_request().
    """

    def __init__(self, formatter: StructuredJsonFormatter, stream: Any = None) -> None:
        super().__init__()
        self._formatter = formatter
        self._stream = stream or sys.stdout
        self.setFormatter(formatter)

    def emit(self, record: logging.LogRecord) -> None:
        ctx = RequestContext.current()
        if ctx is None:
            # Outside request — emit immediately
            self._write(record)
            return

        # Inside request — buffer
        if not hasattr(ctx, "_log_buffer"):
            ctx._log_buffer = deque(maxlen=1000)  # type: ignore[attr-defined]
        ctx._log_buffer.append(record)  # type: ignore[attr-defined]

    def flush_request(self, ctx: RequestContext) -> None:
        """Emit all buffered records for this request."""
        buf: deque[logging.LogRecord] = getattr(ctx, "_log_buffer", deque())
        for record in buf:
            self._write(record)
        buf.clear()

    def drop_request(self, ctx: RequestContext) -> None:
        """Discard all buffered records for this request."""
        buf: deque[logging.LogRecord] = getattr(ctx, "_log_buffer", deque())
        buf.clear()

    def _write(self, record: logging.LogRecord) -> None:
        try:
            msg = self._formatter.format(record)
            self._stream.write(msg + "\n")
            self._stream.flush()
        except Exception:
            self.handleError(record)


_handler: BufferingHandler | None = None


def get_handler() -> BufferingHandler | None:
    return _handler


def configure_logging(
    level: str,
    service_name: str = "ocr-service",
    service_version: str = "0.1.0",
    environment: str = "development",
    region: str = "",
) -> None:
    """Replace default logging with structured JSON + buffering handler."""
    global _handler

    service_context = {
        "service": service_name,
        "version": service_version,
        "env": environment,
    }
    if region:
        service_context["region"] = region

    formatter = StructuredJsonFormatter(service_context)
    _handler = BufferingHandler(formatter)
    _handler.setLevel(getattr(logging, level.upper(), logging.INFO))

    root = logging.getLogger()
    root.handlers.clear()
    root.addHandler(_handler)
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
