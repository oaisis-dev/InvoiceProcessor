"""Tests for launchd plist and cron job log validation checks."""
from __future__ import annotations

import plistlib
from pathlib import Path
from unittest.mock import patch

from src.ops.plist_checks import (
    validate_cron_log_errors,
    validate_cron_log_recency,
    validate_plist_loaded,
    validate_plist_schedule,
)


class TestPlistLoaded:
    def test_loaded(self) -> None:
        loaded = {"com.oaisis.sandman.meeting-scan", "com.oaisis.sandman.other"}
        result = validate_plist_loaded("com.oaisis.sandman.meeting-scan", loaded)
        assert result.status == "green"

    def test_not_loaded(self) -> None:
        result = validate_plist_loaded("com.oaisis.sandman.meeting-scan", set())
        assert result.status == "red"
        assert "NOT loaded" in result.detail


class TestPlistSchedule:
    def _write_plist(self, tmp_path: Path, label: str, data: dict) -> Path:
        plist_dir = tmp_path / "Library" / "LaunchAgents"
        plist_dir.mkdir(parents=True)
        plist_file = plist_dir / f"{label}.plist"
        with open(plist_file, "wb") as f:
            plistlib.dump(data, f)
        return plist_dir

    def test_correct_schedule(self, tmp_path: Path) -> None:
        label = "com.oaisis.sandman.meeting-scan"
        plist_data = {
            "Label": label,
            "ProgramArguments": ["/bin/echo", "hello"],
            "StartCalendarInterval": {"Hour": 5, "Minute": 0},
        }
        plist_dir = self._write_plist(tmp_path, label, plist_data)

        with patch("src.ops.plist_checks.LAUNCH_AGENTS_DIR", plist_dir):
            result = validate_plist_schedule(
                label, {"description": "Meeting scan", "expected_hour": 5, "expected_minute": 0}
            )
        assert result.status == "green"
        assert not result.warnings
        assert not result.errors

    def test_conflicting_keys(self, tmp_path: Path) -> None:
        label = "com.oaisis.sandman.meeting-scan"
        plist_data = {
            "Label": label,
            "ProgramArguments": ["/bin/echo", "hello"],
            "StartCalendarInterval": {"Hour": 5, "Minute": 0},
            "StartInterval": 86400,
        }
        plist_dir = self._write_plist(tmp_path, label, plist_data)

        with patch("src.ops.plist_checks.LAUNCH_AGENTS_DIR", plist_dir):
            result = validate_plist_schedule(
                label, {"description": "Meeting scan", "expected_hour": 5, "expected_minute": 0}
            )
        assert result.status == "yellow"
        assert any("undefined" in w.lower() for w in result.warnings)

    def test_wrong_schedule(self, tmp_path: Path) -> None:
        label = "com.oaisis.sandman.meeting-scan"
        plist_data = {
            "Label": label,
            "ProgramArguments": ["/bin/echo", "hello"],
            "StartCalendarInterval": {"Hour": 6, "Minute": 30},
        }
        plist_dir = self._write_plist(tmp_path, label, plist_data)

        with patch("src.ops.plist_checks.LAUNCH_AGENTS_DIR", plist_dir):
            result = validate_plist_schedule(
                label, {"description": "Meeting scan", "expected_hour": 5, "expected_minute": 0}
            )
        assert result.status == "red"
        assert any("mismatch" in e.lower() for e in result.errors)

    def test_missing_plist_file(self, tmp_path: Path) -> None:
        with patch("src.ops.plist_checks.LAUNCH_AGENTS_DIR", tmp_path):
            result = validate_plist_schedule(
                "com.oaisis.sandman.missing",
                {"description": "Missing", "expected_hour": 0, "expected_minute": 0},
            )
        assert result.status == "red"
        assert "not found" in result.detail.lower()

    def test_missing_script_target(self, tmp_path: Path) -> None:
        label = "com.oaisis.sandman.meeting-scan"
        plist_data = {
            "Label": label,
            "ProgramArguments": ["/bin/bash", "/nonexistent/script.sh"],
            "StartCalendarInterval": {"Hour": 5, "Minute": 0},
        }
        plist_dir = self._write_plist(tmp_path, label, plist_data)

        with patch("src.ops.plist_checks.LAUNCH_AGENTS_DIR", plist_dir):
            result = validate_plist_schedule(
                label, {"description": "Meeting scan", "expected_hour": 5, "expected_minute": 0}
            )
        assert result.status == "red"
        assert any("not found" in e.lower() for e in result.errors)


class TestCronLogRecency:
    def test_recent_log(self, tmp_path: Path) -> None:
        log_dir = tmp_path / "logs"
        log_dir.mkdir()
        log_file = log_dir / "meeting-scan-launchd.log"
        log_file.write_text("some log output")

        with patch("src.ops.plist_checks.SANDMAN_ROOT", tmp_path):
            result = validate_cron_log_recency(
                "com.oaisis.sandman.meeting-scan", max_age_hours=36
            )
        assert result.status == "green"

    def test_stale_log(self, tmp_path: Path) -> None:
        import os
        import time

        log_dir = tmp_path / "logs"
        log_dir.mkdir()
        log_file = log_dir / "meeting-scan-launchd.log"
        log_file.write_text("old log output")
        old_time = time.time() - (48 * 3600)
        os.utime(log_file, (old_time, old_time))

        with patch("src.ops.plist_checks.SANDMAN_ROOT", tmp_path):
            result = validate_cron_log_recency(
                "com.oaisis.sandman.meeting-scan", max_age_hours=36
            )
        assert result.status == "red"
        assert "stale" in result.detail.lower()

    def test_missing_log(self, tmp_path: Path) -> None:
        with patch("src.ops.plist_checks.SANDMAN_ROOT", tmp_path):
            result = validate_cron_log_recency("com.oaisis.sandman.meeting-scan")
        assert result.status == "red"
        assert "not found" in result.detail.lower()

    def test_unmapped_label(self) -> None:
        result = validate_cron_log_recency("com.oaisis.sandman.unknown-job")
        assert result.status == "yellow"


class TestCronLogErrors:
    def test_clean_log(self, tmp_path: Path) -> None:
        log_dir = tmp_path / "logs"
        log_dir.mkdir()
        log_file = log_dir / "meeting-scan-launchd.log"
        log_file.write_text("2026-03-09 05:00:05 [INFO] All good\nDone.\n")

        with patch("src.ops.plist_checks.SANDMAN_ROOT", tmp_path):
            result = validate_cron_log_errors("com.oaisis.sandman.meeting-scan")
        assert result.status == "green"
        assert "clean" in result.detail.lower()

    def test_log_with_errors(self, tmp_path: Path) -> None:
        log_dir = tmp_path / "logs"
        log_dir.mkdir()
        log_file = log_dir / "meeting-scan-launchd.log"
        lines = ["2026-03-09 [INFO] OK\n"] * 5 + [
            "2026-03-09 [ERROR] Something broke\n",
            "Traceback (most recent call last):\n",
        ]
        log_file.write_text("".join(lines))

        with patch("src.ops.plist_checks.SANDMAN_ROOT", tmp_path):
            result = validate_cron_log_errors("com.oaisis.sandman.meeting-scan")
        assert result.status == "yellow"
        assert "2 errors" in result.detail

    def test_log_with_many_errors(self, tmp_path: Path) -> None:
        log_dir = tmp_path / "logs"
        log_dir.mkdir()
        log_file = log_dir / "meeting-scan-launchd.log"
        lines = ["2026-03-09 [ERROR] error line\n"] * 15
        log_file.write_text("".join(lines))

        with patch("src.ops.plist_checks.SANDMAN_ROOT", tmp_path):
            result = validate_cron_log_errors("com.oaisis.sandman.meeting-scan")
        assert result.status == "red"

    def test_log_with_deprecation_warnings(self, tmp_path: Path) -> None:
        log_dir = tmp_path / "logs"
        log_dir.mkdir()
        log_file = log_dir / "team-morning-brief.log"
        log_file.write_text(
            "FutureWarning: Python 3.9 EOL\n"
            "DeprecationWarning: old API\n"
            "[INFO] Brief completed\n"
        )

        with patch("src.ops.plist_checks.SANDMAN_ROOT", tmp_path):
            result = validate_cron_log_errors("com.oaisis.sandman.team-morning-brief")
        assert result.status == "green"
        assert result.warnings
