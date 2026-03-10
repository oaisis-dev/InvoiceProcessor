"""Tests for deployment validation data classes."""
from __future__ import annotations

from src.ops.models import CheckResult, ValidationReport


class TestCheckResult:
    def test_green_result(self) -> None:
        r = CheckResult(name="test", status="green", detail="OK")
        d = r.to_dict()
        assert d["status"] == "green"
        assert "warnings" not in d
        assert "errors" not in d

    def test_result_with_warnings(self) -> None:
        r = CheckResult(name="test", status="yellow", detail="Warn", warnings=["w1"])
        d = r.to_dict()
        assert d["warnings"] == ["w1"]

    def test_result_with_errors(self) -> None:
        r = CheckResult(name="test", status="red", detail="Bad", errors=["e1", "e2"])
        d = r.to_dict()
        assert d["errors"] == ["e1", "e2"]


class TestValidationReport:
    def test_empty_report_is_green(self) -> None:
        report = ValidationReport(timestamp="2026-01-01T00:00:00")
        assert report.overall_status == "GREEN"

    def test_yellow_overrides_green(self) -> None:
        report = ValidationReport(
            timestamp="2026-01-01T00:00:00",
            checks=[
                CheckResult(name="a", status="green", detail="OK"),
                CheckResult(name="b", status="yellow", detail="Warn"),
            ],
        )
        assert report.overall_status == "YELLOW"

    def test_red_overrides_yellow(self) -> None:
        report = ValidationReport(
            timestamp="2026-01-01T00:00:00",
            checks=[
                CheckResult(name="a", status="green", detail="OK"),
                CheckResult(name="b", status="yellow", detail="Warn"),
                CheckResult(name="c", status="red", detail="Bad"),
            ],
        )
        assert report.overall_status == "RED"

    def test_to_dict_structure(self) -> None:
        report = ValidationReport(
            timestamp="2026-01-01",
            checks=[CheckResult(name="x", status="green", detail="OK")],
        )
        d = report.to_dict()
        assert d["timestamp"] == "2026-01-01"
        assert d["status"] == "GREEN"
        assert len(d["checks"]) == 1
        assert d["checks"][0]["name"] == "x"
