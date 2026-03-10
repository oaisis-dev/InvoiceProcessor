"""Launchd plist and cron job log validation checks."""
from __future__ import annotations

import logging
import plistlib
import subprocess
from datetime import datetime
from pathlib import Path
from typing import Any

from src.ops.models import LAUNCH_AGENTS_DIR, LOG_FILE_MAP, SANDMAN_ROOT, CheckResult

logger = logging.getLogger("sandman.deployment_validator")


def _parse_plist(path: Path) -> dict[str, Any]:
    """Parse a launchd plist file."""
    with open(path, "rb") as f:
        result: dict[str, Any] = plistlib.load(f)
        return result


def _get_loaded_jobs() -> set[str]:
    """Get set of loaded launchd job labels."""
    try:
        result = subprocess.run(
            ["launchctl", "list"],
            capture_output=True,
            text=True,
            timeout=10,
        )
        loaded = set()
        for line in result.stdout.strip().split("\n"):
            parts = line.split("\t")
            if len(parts) >= 3 and "com.oaisis.sandman" in parts[2]:
                loaded.add(parts[2])
        return loaded
    except Exception as e:
        logger.warning("Failed to query launchctl: %s", e)
        return set()


def validate_plist_loaded(label: str, loaded_jobs: set[str]) -> CheckResult:
    """Check that a plist is loaded in launchd."""
    if label in loaded_jobs:
        return CheckResult(
            name=f"plist_loaded:{label}",
            status="green",
            detail=f"{label} is loaded",
        )
    return CheckResult(
        name=f"plist_loaded:{label}",
        status="red",
        detail=f"{label} is NOT loaded in launchd",
        errors=[f"Run: launchctl load ~/Library/LaunchAgents/{label}.plist"],
    )


def validate_plist_schedule(label: str, spec: dict[str, Any]) -> CheckResult:
    """Validate plist schedule configuration and detect conflicts."""
    plist_path = LAUNCH_AGENTS_DIR / f"{label}.plist"
    warnings: list[str] = []
    errors: list[str] = []

    if not plist_path.exists():
        return CheckResult(
            name=f"plist_schedule:{label}",
            status="red",
            detail=f"Plist file not found: {plist_path}",
            errors=[f"Missing plist: {plist_path}"],
        )

    try:
        plist_data = _parse_plist(plist_path)
    except Exception as e:
        return CheckResult(
            name=f"plist_schedule:{label}",
            status="red",
            detail=f"Failed to parse plist: {e}",
            errors=[str(e)],
        )

    # Check for conflicting StartCalendarInterval + StartInterval
    has_calendar = "StartCalendarInterval" in plist_data
    has_interval = "StartInterval" in plist_data
    if has_calendar and has_interval:
        warnings.append(
            "Both StartCalendarInterval and StartInterval present — "
            "Apple docs state behavior is undefined when both are set"
        )

    # Validate schedule matches expected time
    if has_calendar:
        cal = plist_data["StartCalendarInterval"]
        actual_hour = cal.get("Hour")
        actual_minute = cal.get("Minute")
        expected_hour = spec["expected_hour"]
        expected_minute = spec["expected_minute"]

        if actual_hour != expected_hour or actual_minute != expected_minute:
            errors.append(
                f"Schedule mismatch: expected {expected_hour:02d}:{expected_minute:02d}, "
                f"got {actual_hour:02d}:{actual_minute:02d}"
            )

    # Check that ProgramArguments target exists
    prog_args = plist_data.get("ProgramArguments", [])
    if prog_args:
        script_path = None
        for arg in prog_args:
            if arg.endswith((".sh", ".py")):
                script_path = Path(arg)
                break
        if script_path and not script_path.exists():
            errors.append(f"Target script not found: {script_path}")

    status = "red" if errors else ("yellow" if warnings else "green")
    exp_h, exp_m = spec["expected_hour"], spec["expected_minute"]
    detail = f"{spec['description']} schedule at {exp_h:02d}:{exp_m:02d}"
    if warnings:
        detail += f" ({len(warnings)} warning(s))"
    if errors:
        detail += f" ({len(errors)} error(s))"

    return CheckResult(
        name=f"plist_schedule:{label}",
        status=status,
        detail=detail,
        warnings=warnings,
        errors=errors,
    )


# ---------------------------------------------------------------------------
# Log recency validation
# ---------------------------------------------------------------------------


def validate_cron_log_recency(
    label: str,
    max_age_hours: int = 36,
) -> CheckResult:
    """Check that a cron job has run recently based on log file modification time."""
    log_name = LOG_FILE_MAP.get(label)
    if not log_name:
        return CheckResult(
            name=f"log_recency:{label}",
            status="yellow",
            detail=f"No log mapping for {label}",
        )

    log_path = SANDMAN_ROOT / "logs" / log_name
    if not log_path.exists():
        return CheckResult(
            name=f"log_recency:{label}",
            status="red",
            detail=f"Log file not found: {log_path.name}",
            errors=[f"Missing log: {log_path}"],
        )

    mtime = datetime.fromtimestamp(log_path.stat().st_mtime)
    age = datetime.now() - mtime
    age_hours = age.total_seconds() / 3600

    if age_hours > max_age_hours:
        return CheckResult(
            name=f"log_recency:{label}",
            status="red",
            detail=f"Last run {age_hours:.1f}h ago (stale, max {max_age_hours}h)",
            errors=[f"Log {log_name} last modified: {mtime.isoformat()}"],
        )

    return CheckResult(
        name=f"log_recency:{label}",
        status="green",
        detail=f"Last run {age_hours:.1f}h ago",
    )


def validate_cron_log_errors(label: str, tail_lines: int = 100) -> CheckResult:
    """Scan recent log lines for error patterns."""
    log_name = LOG_FILE_MAP.get(label)
    if not log_name:
        return CheckResult(
            name=f"log_errors:{label}",
            status="yellow",
            detail=f"No log mapping for {label}",
        )

    log_path = SANDMAN_ROOT / "logs" / log_name
    if not log_path.exists():
        return CheckResult(
            name=f"log_errors:{label}",
            status="yellow",
            detail=f"Log file not found: {log_path.name}",
        )

    try:
        lines = log_path.read_text(errors="replace").splitlines()[-tail_lines:]
    except Exception as e:
        return CheckResult(
            name=f"log_errors:{label}",
            status="yellow",
            detail=f"Failed to read log: {e}",
        )

    error_patterns = ["[ERROR]", "ERROR:", "Traceback", "Exception:", "CRITICAL"]
    warning_patterns = ["FutureWarning", "DeprecationWarning", "NotOpenSSLWarning"]

    error_count = 0
    warning_count = 0
    found_errors: list[str] = []

    for line in lines:
        if any(p in line for p in error_patterns):
            error_count += 1
            if len(found_errors) < 5:
                found_errors.append(line.strip()[:150])
        if any(p in line for p in warning_patterns):
            warning_count += 1

    warnings: list[str] = []
    if warning_count > 0:
        warnings.append(f"{warning_count} deprecation/future warnings in logs")

    if error_count > 10:
        return CheckResult(
            name=f"log_errors:{label}",
            status="red",
            detail=f"{error_count} errors in last {tail_lines} lines",
            errors=found_errors,
            warnings=warnings,
        )
    if error_count > 0:
        return CheckResult(
            name=f"log_errors:{label}",
            status="yellow",
            detail=f"{error_count} errors in last {tail_lines} lines",
            errors=found_errors,
            warnings=warnings,
        )
    if warning_count > 0:
        return CheckResult(
            name=f"log_errors:{label}",
            status="green",
            detail=f"No errors ({warning_count} warnings)",
            warnings=warnings,
        )

    return CheckResult(
        name=f"log_errors:{label}",
        status="green",
        detail="Clean logs",
    )
