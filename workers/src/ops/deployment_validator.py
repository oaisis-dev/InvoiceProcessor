"""Deployment pipeline, cron job health, and dependency freshness validator.

Validates:
  - Launchd plists: loaded, schedule correctness, no conflicting keys.
  - Cron job logs: recent execution, exit codes, error patterns.
  - CI/CD workflows: required files present, required steps defined.
  - Dependency freshness: pinned versions in requirements.txt / package.json.

Usage:
    python -m src.ops.deployment_validator          # Full validation
    python -m src.ops.deployment_validator --json   # JSON output
"""
from __future__ import annotations

import json
import logging
import sys
from datetime import datetime

from src.ops.ci_dep_checks import (
    validate_ci_workflows,
    validate_frontend_dependencies,
    validate_python_dependencies,
    validate_sandman_python_version,
)
from src.ops.models import CRITICAL_CRON_JOBS, ValidationReport
from src.ops.plist_checks import (
    _get_loaded_jobs,
    validate_cron_log_errors,
    validate_cron_log_recency,
    validate_plist_loaded,
    validate_plist_schedule,
)

logger = logging.getLogger("sandman.deployment_validator")


# ---------------------------------------------------------------------------
# Orchestrator
# ---------------------------------------------------------------------------


def run_full_validation() -> ValidationReport:
    """Run all deployment validation checks."""
    report = ValidationReport(timestamp=datetime.now().isoformat())

    # Load launchd state once
    loaded_jobs = _get_loaded_jobs()

    # Validate each critical cron job
    for label, spec in CRITICAL_CRON_JOBS.items():
        report.checks.append(validate_plist_loaded(label, loaded_jobs))
        report.checks.append(validate_plist_schedule(label, spec))
        report.checks.append(validate_cron_log_recency(label))
        report.checks.append(validate_cron_log_errors(label))

    # CI/CD pipeline
    report.checks.append(validate_ci_workflows())

    # Dependency freshness
    report.checks.append(validate_python_dependencies())
    report.checks.append(validate_frontend_dependencies())

    # Sandman runtime
    report.checks.append(validate_sandman_python_version())

    return report


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def main() -> None:
    """CLI entry point."""
    import argparse

    parser = argparse.ArgumentParser(description="Deployment & cron health validator")
    parser.add_argument("--json", action="store_true", help="JSON output only")
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )

    report = run_full_validation()

    if args.json:
        print(json.dumps(report.to_dict(), indent=2))
    else:
        print(f"[{report.overall_status}] Deployment Validation — {report.timestamp}")
        print()
        for check in report.checks:
            marker = {"green": ".", "yellow": "!", "red": "X"}[check.status]
            print(f"  [{marker}] {check.name}: {check.detail}")
            for w in check.warnings:
                print(f"      WARN: {w}")
            for e in check.errors:
                print(f"      ERR:  {e}")

    sys.exit({"GREEN": 0, "YELLOW": 1, "RED": 2}[report.overall_status])


if __name__ == "__main__":
    main()
