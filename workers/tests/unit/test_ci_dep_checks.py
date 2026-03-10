"""Tests for CI/CD, dependency, and Python version validation checks."""
from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

from src.ops.ci_dep_checks import (
    _parse_package_json_versions,
    _parse_requirements_versions,
    validate_ci_workflows,
    validate_frontend_dependencies,
    validate_python_dependencies,
    validate_sandman_python_version,
)


class TestCIWorkflows:
    def test_all_workflows_present(self, tmp_path: Path) -> None:
        wf_dir = tmp_path / ".github" / "workflows"
        wf_dir.mkdir(parents=True)

        (wf_dir / "ci.yml").write_text(
            "name: CI\njobs:\n  lint:\n  type check:\n  test:\n  build:\n"
        )
        (wf_dir / "deploy-workers.yml").write_text(
            "name: Deploy\nsteps:\n  - uses: google-github-actions/auth@v2\n"
            "  - uses: google-github-actions/deploy-cloudrun@v2\n"
        )
        (wf_dir / "deploy-frontend.yml").write_text(
            "name: Deploy\nsteps:\n  - uses: google-github-actions/auth@v2\n"
            "  - gcloud run deploy\n"
        )

        with patch("src.ops.ci_dep_checks.WORKSPACE_ROOT", tmp_path):
            result = validate_ci_workflows()
        assert result.status == "green"

    def test_missing_workflow(self, tmp_path: Path) -> None:
        wf_dir = tmp_path / ".github" / "workflows"
        wf_dir.mkdir(parents=True)
        (wf_dir / "ci.yml").write_text("name: CI\nlint\ntype check\ntest\nbuild\n")

        with patch("src.ops.ci_dep_checks.WORKSPACE_ROOT", tmp_path):
            result = validate_ci_workflows()
        assert result.status == "red"
        assert "missing" in result.detail.lower()

    def test_missing_workflows_dir(self, tmp_path: Path) -> None:
        with patch("src.ops.ci_dep_checks.WORKSPACE_ROOT", tmp_path):
            result = validate_ci_workflows()
        assert result.status == "red"


class TestParseRequirements:
    def test_pinned_versions(self, tmp_path: Path) -> None:
        req = tmp_path / "requirements.txt"
        req.write_text("fastapi==0.115.12\nuvicorn==0.34.1\n# comment\n\n")
        versions = _parse_requirements_versions(req)
        assert versions == {"fastapi": "==0.115.12", "uvicorn": "==0.34.1"}

    def test_flexible_versions(self, tmp_path: Path) -> None:
        req = tmp_path / "requirements.txt"
        req.write_text("tenacity>=8.2.0\ngoogle-genai>=1.64.0\n")
        versions = _parse_requirements_versions(req)
        assert versions["tenacity"] == ">=8.2.0"

    def test_missing_file(self, tmp_path: Path) -> None:
        versions = _parse_requirements_versions(tmp_path / "missing.txt")
        assert versions == {}


class TestParsePackageJson:
    def test_parses_deps(self, tmp_path: Path) -> None:
        pkg = tmp_path / "package.json"
        pkg.write_text(json.dumps({
            "dependencies": {"react": "19.2.3", "next": "16.1.6"},
            "devDependencies": {"typescript": "^5"},
        }))
        versions = _parse_package_json_versions(pkg)
        assert versions["react"] == "19.2.3"
        assert versions["next"] == "16.1.6"
        assert versions["typescript"] == "^5"

    def test_missing_file(self, tmp_path: Path) -> None:
        versions = _parse_package_json_versions(tmp_path / "missing.json")
        assert versions == {}


class TestPythonDependencies:
    def test_with_requirements(self, tmp_path: Path) -> None:
        workers = tmp_path / "workers"
        workers.mkdir()
        req = workers / "requirements.txt"
        req.write_text("fastapi==0.115.12\ntenacity>=8.2.0\nruff>=0.4.0\n")

        with patch("src.ops.ci_dep_checks.WORKSPACE_ROOT", tmp_path):
            result = validate_python_dependencies()
        assert result.status == "green"
        assert "3 deps" in result.detail

    def test_many_unpinned(self, tmp_path: Path) -> None:
        workers = tmp_path / "workers"
        workers.mkdir()
        req = workers / "requirements.txt"
        req.write_text("a>=1.0\nb>=2.0\nc>=3.0\nd>=4.0\n")

        with patch("src.ops.ci_dep_checks.WORKSPACE_ROOT", tmp_path):
            result = validate_python_dependencies()
        assert result.status == "yellow"

    def test_missing_requirements(self, tmp_path: Path) -> None:
        with patch("src.ops.ci_dep_checks.WORKSPACE_ROOT", tmp_path):
            result = validate_python_dependencies()
        assert result.status == "red"


class TestFrontendDependencies:
    def test_with_package_json(self, tmp_path: Path) -> None:
        frontend = tmp_path / "frontend"
        frontend.mkdir()
        pkg = frontend / "package.json"
        pkg.write_text(json.dumps({
            "dependencies": {"react": "^19.0.0"},
            "devDependencies": {"typescript": "^5"},
        }))

        with patch("src.ops.ci_dep_checks.WORKSPACE_ROOT", tmp_path):
            result = validate_frontend_dependencies()
        assert result.status == "green"

    def test_missing_package_json(self, tmp_path: Path) -> None:
        with patch("src.ops.ci_dep_checks.WORKSPACE_ROOT", tmp_path):
            result = validate_frontend_dependencies()
        assert result.status == "red"


class TestSandmanPythonVersion:
    def test_eol_python(self, tmp_path: Path) -> None:
        venv_bin = tmp_path / ".venv" / "bin"
        venv_bin.mkdir(parents=True)
        python_stub = venv_bin / "python"
        python_stub.write_text("#!/bin/sh\necho 'Python 3.9.6'\n")
        python_stub.chmod(0o755)

        with patch("src.ops.ci_dep_checks.SANDMAN_ROOT", tmp_path):
            result = validate_sandman_python_version()
        assert result.status == "yellow"
        assert "EOL" in result.detail

    def test_current_python(self, tmp_path: Path) -> None:
        venv_bin = tmp_path / ".venv" / "bin"
        venv_bin.mkdir(parents=True)
        python_stub = venv_bin / "python"
        python_stub.write_text("#!/bin/sh\necho 'Python 3.12.1'\n")
        python_stub.chmod(0o755)

        with patch("src.ops.ci_dep_checks.SANDMAN_ROOT", tmp_path):
            result = validate_sandman_python_version()
        assert result.status == "green"

    def test_missing_venv(self, tmp_path: Path) -> None:
        with patch("src.ops.ci_dep_checks.SANDMAN_ROOT", tmp_path):
            result = validate_sandman_python_version()
        assert result.status == "yellow"
