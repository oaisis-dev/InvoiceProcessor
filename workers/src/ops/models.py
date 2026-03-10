"""Data classes and constants for deployment validation."""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

WORKSPACE_ROOT = Path(__file__).resolve().parent.parent.parent.parent  # ii-codebase/
SANDMAN_ROOT = Path.home() / "sandman-workspace"
LAUNCH_AGENTS_DIR = Path.home() / "Library" / "LaunchAgents"

CRITICAL_CRON_JOBS: dict[str, dict[str, Any]] = {
    "com.oaisis.sandman.meeting-scan": {
        "description": "Meeting scan",
        "expected_hour": 5,
        "expected_minute": 0,
    },
    "com.oaisis.sandman.outbound-prospecting": {
        "description": "Outbound prospecting",
        "expected_hour": 23,
        "expected_minute": 0,
    },
    "com.oaisis.sandman.team-morning-brief": {
        "description": "Team morning brief",
        "expected_hour": 7,
        "expected_minute": 0,
    },
}

REQUIRED_WORKFLOWS = ["ci.yml", "deploy-workers.yml", "deploy-frontend.yml"]

LOG_FILE_MAP: dict[str, str] = {
    "com.oaisis.sandman.meeting-scan": "meeting-scan-launchd.log",
    "com.oaisis.sandman.outbound-prospecting": "outbound-prospecting-stderr.log",
    "com.oaisis.sandman.team-morning-brief": "team-morning-brief.log",
}


# ---------------------------------------------------------------------------
# Data classes
# ---------------------------------------------------------------------------


@dataclass
class CheckResult:
    """Result of a single validation check."""

    name: str
    status: str  # "green", "yellow", "red"
    detail: str
    warnings: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        """Serialize to dictionary."""
        d: dict[str, Any] = {
            "name": self.name,
            "status": self.status,
            "detail": self.detail,
        }
        if self.warnings:
            d["warnings"] = self.warnings
        if self.errors:
            d["errors"] = self.errors
        return d


@dataclass
class ValidationReport:
    """Aggregate report from all checks."""

    timestamp: str
    checks: list[CheckResult] = field(default_factory=list)

    @property
    def overall_status(self) -> str:
        """Compute overall status from individual checks."""
        statuses = [c.status for c in self.checks]
        if "red" in statuses:
            return "RED"
        if "yellow" in statuses:
            return "YELLOW"
        return "GREEN"

    def to_dict(self) -> dict[str, Any]:
        """Serialize the full report."""
        return {
            "timestamp": self.timestamp,
            "status": self.overall_status,
            "checks": [c.to_dict() for c in self.checks],
        }
