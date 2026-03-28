"""Domain types for extraction quality scoring and cross-field validation."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class QualityScore:
    """Result of scoring an extraction's completeness and validity (0–100)."""

    score: int
    issues: list[str] = field(default_factory=list)
    missing_critical_fields: list[str] = field(default_factory=list)
    invalid_fields: list[str] = field(default_factory=list)


@dataclass
class ConsistencyIssue:
    """A single cross-field validation issue."""

    field: str
    issue: str
    severity: str  # "error" | "warning"


@dataclass
class FieldFix:
    """A suggested programmatic fix for a field value."""

    field: str
    value: Any
    reason: str


@dataclass
class ConsistencyResult:
    """Outcome of cross-field consistency validation."""

    is_valid: bool
    issues: list[ConsistencyIssue] = field(default_factory=list)
    suggested_fixes: list[FieldFix] = field(default_factory=list)
