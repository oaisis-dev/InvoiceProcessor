"""Shared serialization helpers for route responses."""

from __future__ import annotations

import dataclasses
from datetime import datetime
from typing import Any


def to_dict(obj: Any) -> dict[str, Any]:
    """Convert a dataclass instance to a JSON-serializable dict."""
    d = dataclasses.asdict(obj)
    return _serialize(d)


def _serialize(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _serialize(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_serialize(v) for v in value]
    if isinstance(value, datetime):
        return value.isoformat()
    return value
