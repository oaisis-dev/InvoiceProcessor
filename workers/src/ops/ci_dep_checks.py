"""CI/CD pipeline, dependency freshness, and runtime validation checks."""
from __future__ import annotations

import json
import logging
import re
import subprocess
from pathlib import Path

from src.ops.models import REQUIRED_WORKFLOWS, SANDMAN_ROOT, WORKSPACE_ROOT, CheckResult

logger = logging.getLogger("sandman.deployment_validator")


# ---------------------------------------------------------------------------
# CI/CD pipeline validation
# ---------------------------------------------------------------------------


def validate_ci_workflows() -> CheckResult:
    """Verify required GitHub Actions workflow files exist and contain expected steps."""
    workflows_dir = WORKSPACE_ROOT / ".github" / "workflows"
    missing: list[str] = []
    issues: list[str] = []
    warnings: list[str] = []

    if not workflows_dir.exists():
        return CheckResult(
            name="ci_workflows",
            status="red",
            detail=".github/workflows/ directory not found",
            errors=["Missing CI/CD workflow directory"],
        )

    for wf_name in REQUIRED_WORKFLOWS:
        wf_path = workflows_dir / wf_name
        if not wf_path.exists():
            missing.append(wf_name)
            continue

        content = wf_path.read_text()

        # Validate CI workflow has essential steps
        if wf_name == "ci.yml":
            for step in ["lint", "type check", "test", "build"]:
                if step.lower() not in content.lower():
                    issues.append(f"ci.yml missing expected step: {step}")

        # Validate deploy workflows have auth + deploy
        if "deploy" in wf_name:
            if "google-github-actions/auth" not in content:
                issues.append(f"{wf_name} missing GCP auth step")
            if "deploy-cloudrun" not in content and "gcloud run" not in content:
                issues.append(f"{wf_name} missing Cloud Run deploy step")

            # Check for hardcoded secrets
            if re.search(r"(?:api[_-]?key|password|token)\s*[:=]\s*['\"][^$]", content, re.I):
                warnings.append(f"{wf_name} may contain hardcoded secrets")

    if missing:
        return CheckResult(
            name="ci_workflows",
            status="red",
            detail=f"{len(missing)} workflow(s) missing: {', '.join(missing)}",
            errors=[f"Missing: {m}" for m in missing],
            warnings=warnings,
        )

    if issues:
        return CheckResult(
            name="ci_workflows",
            status="yellow",
            detail=f"{len(issues)} issue(s) in workflows",
            errors=issues,
            warnings=warnings,
        )

    return CheckResult(
        name="ci_workflows",
        status="green",
        detail=f"All {len(REQUIRED_WORKFLOWS)} workflows present and valid",
        warnings=warnings,
    )


# ---------------------------------------------------------------------------
# Dependency freshness
# ---------------------------------------------------------------------------


def _parse_requirements_versions(req_path: Path) -> dict[str, str]:
    """Parse package==version from a requirements.txt file."""
    versions: dict[str, str] = {}
    if not req_path.exists():
        return versions
    for line in req_path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        m = re.match(r"^([a-zA-Z0-9_-]+)\s*([><=!~]+)\s*(.+)$", line)
        if m:
            versions[m.group(1)] = f"{m.group(2)}{m.group(3)}"
    return versions


def _parse_package_json_versions(pkg_path: Path) -> dict[str, str]:
    """Parse dependency versions from package.json."""
    versions: dict[str, str] = {}
    if not pkg_path.exists():
        return versions
    try:
        data = json.loads(pkg_path.read_text())
        for section in ("dependencies", "devDependencies"):
            for pkg, ver in data.get(section, {}).items():
                versions[pkg] = ver
    except Exception:
        pass
    return versions


def validate_python_dependencies() -> CheckResult:
    """Check Python dependency declarations for staleness indicators."""
    req_path = WORKSPACE_ROOT / "workers" / "requirements.txt"
    if not req_path.exists():
        return CheckResult(
            name="python_deps",
            status="red",
            detail="workers/requirements.txt not found",
            errors=["Missing requirements file"],
        )

    versions = _parse_requirements_versions(req_path)
    warnings: list[str] = []

    unpinned = [
        pkg for pkg, ver in versions.items() if ver.startswith(">=") and "<" not in ver
    ]
    if unpinned:
        warnings.append(f"Unpinned (>=) deps: {', '.join(unpinned)}")

    return CheckResult(
        name="python_deps",
        status="yellow" if len(unpinned) > 3 else "green",
        detail=f"{len(versions)} deps declared, {len(unpinned)} unpinned",
        warnings=warnings,
    )


def validate_frontend_dependencies() -> CheckResult:
    """Check frontend dependency declarations."""
    pkg_path = WORKSPACE_ROOT / "frontend" / "package.json"
    if not pkg_path.exists():
        return CheckResult(
            name="frontend_deps",
            status="red",
            detail="frontend/package.json not found",
            errors=["Missing package.json"],
        )

    versions = _parse_package_json_versions(pkg_path)
    warnings: list[str] = []

    caret_deps = [pkg for pkg, ver in versions.items() if ver.startswith("^")]
    if caret_deps:
        warnings.append(f"{len(caret_deps)} caret-range (^) deps (normal for npm)")

    return CheckResult(
        name="frontend_deps",
        status="green",
        detail=f"{len(versions)} deps declared",
        warnings=warnings,
    )


# ---------------------------------------------------------------------------
# Sandman Python version check
# ---------------------------------------------------------------------------


def validate_sandman_python_version() -> CheckResult:
    """Check the Python version used by sandman-workspace venv."""
    venv_python = SANDMAN_ROOT / ".venv" / "bin" / "python"
    if not venv_python.exists():
        return CheckResult(
            name="sandman_python",
            status="yellow",
            detail="Sandman venv not found",
        )

    try:
        result = subprocess.run(
            [str(venv_python), "--version"],
            capture_output=True,
            text=True,
            timeout=5,
        )
        version_str = result.stdout.strip()  # "Python 3.9.6"
        m = re.match(r"Python (\d+)\.(\d+)", version_str)
        if m:
            major, minor = int(m.group(1)), int(m.group(2))
            if major == 3 and minor < 10:
                return CheckResult(
                    name="sandman_python",
                    status="yellow",
                    detail=f"{version_str} is EOL — upgrade to 3.11+",
                    warnings=[
                        f"Python {major}.{minor} reached end-of-life. "
                        "Google libraries emit FutureWarning."
                    ],
                )
            return CheckResult(
                name="sandman_python",
                status="green",
                detail=version_str,
            )
        return CheckResult(
            name="sandman_python",
            status="yellow",
            detail=f"Could not parse: {version_str}",
        )
    except Exception as e:
        return CheckResult(
            name="sandman_python",
            status="yellow",
            detail=f"Check failed: {e}",
        )
