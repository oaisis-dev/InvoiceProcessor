"""Integration test for the full deployment validation orchestrator."""
from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

from src.ops.deployment_validator import run_full_validation


class TestRunFullValidation:
    def test_produces_report(self, tmp_path: Path) -> None:
        """Smoke test: full validation produces a well-formed report."""
        # Set up minimal filesystem structure
        wf_dir = tmp_path / ".github" / "workflows"
        wf_dir.mkdir(parents=True)
        (wf_dir / "ci.yml").write_text("lint\ntype check\ntest\nbuild\n")
        (wf_dir / "deploy-workers.yml").write_text(
            "google-github-actions/auth\ndeploy-cloudrun\n"
        )
        (wf_dir / "deploy-frontend.yml").write_text(
            "google-github-actions/auth\ngcloud run\n"
        )

        workers_dir = tmp_path / "workers"
        workers_dir.mkdir()
        (workers_dir / "requirements.txt").write_text("fastapi==0.1.0\n")

        frontend_dir = tmp_path / "frontend"
        frontend_dir.mkdir()
        (frontend_dir / "package.json").write_text(
            json.dumps({"dependencies": {"react": "^19"}, "devDependencies": {}})
        )

        sandman = tmp_path / "sandman"
        log_dir = sandman / "logs"
        log_dir.mkdir(parents=True)
        for log_name in [
            "meeting-scan-launchd.log",
            "outbound-prospecting-stderr.log",
            "team-morning-brief.log",
        ]:
            (log_dir / log_name).write_text("[INFO] OK\n")

        with (
            patch("src.ops.ci_dep_checks.WORKSPACE_ROOT", tmp_path),
            patch("src.ops.plist_checks.SANDMAN_ROOT", sandman),
            patch("src.ops.plist_checks.LAUNCH_AGENTS_DIR", tmp_path / "LaunchAgents"),
            patch("src.ops.plist_checks._get_loaded_jobs", return_value=set()),
        ):
            report = run_full_validation()

        assert report.timestamp
        assert len(report.checks) > 0
        assert report.overall_status in ("GREEN", "YELLOW", "RED")

        # Verify serialization works
        d = report.to_dict()
        assert "checks" in d
        assert "status" in d
