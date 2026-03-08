"""Tests for WIG tracker."""

from __future__ import annotations

from datetime import date
from pathlib import Path

from src.revenue.models import CustomerStatus, FoundingCustomer, PipelineOpportunity, PipelineStage
from src.revenue.projection import MRRProjectionModel
from src.revenue.wig_tracker import (
    _daily_mrr_needed,
    format_summary,
    generate_wig_report,
    report_to_dict,
    save_report,
)


def _make_populated_model() -> MRRProjectionModel:
    """Create a model with sample data for testing."""
    model = MRRProjectionModel(
        launch_date=date(2026, 3, 20),
        wig_arr_target=10_000_000.0,
    )
    model.add_customer(
        FoundingCustomer(
            slot_number=1,
            name="Active Corp",
            status=CustomerStatus.active,
            location_count=50,
            start_date=date(2026, 3, 20),
        )
    )
    model.add_customer(
        FoundingCustomer(
            slot_number=2,
            name="Prospect Corp",
            status=CustomerStatus.prospect,
            location_count=100,
            start_date=date(2026, 5, 1),
        )
    )
    model.add_pipeline_opportunity(
        PipelineOpportunity(
            name="Pipeline Corp",
            stage=PipelineStage.negotiation,
            location_count=40,
            expected_close_date=date(2026, 6, 1),
        )
    )
    return model


class TestGenerateWIGReport:
    def test_report_has_required_fields(self) -> None:
        model = _make_populated_model()
        report = generate_wig_report(model, date(2026, 6, 1))

        assert report.report_date == date(2026, 6, 1)
        assert report.launch_date == date(2026, 3, 20)
        assert report.wig_arr_target == 10_000_000.0
        assert report.wig_mrr_target > 0
        assert report.days_remaining > 0
        assert isinstance(report.on_track, bool)

    def test_report_with_active_customer(self) -> None:
        model = _make_populated_model()
        report = generate_wig_report(model, date(2026, 4, 1))

        # Active Corp: 50 * 100 = $5,000
        assert report.current_mrr >= 5_000.0
        assert report.slot_summary.active == 1
        assert report.slot_summary.prospects == 1

    def test_report_days_remaining(self) -> None:
        model = _make_populated_model()
        report = generate_wig_report(model, date(2026, 12, 1))
        assert report.days_remaining == 30  # Dec 1 to Dec 31

    def test_report_monthly_projections_included(self) -> None:
        model = _make_populated_model()
        report = generate_wig_report(model, date(2026, 6, 1))
        assert len(report.monthly_projections) > 0

    def test_report_pipeline_included(self) -> None:
        model = _make_populated_model()
        report = generate_wig_report(model, date(2026, 6, 1))
        assert len(report.pipeline_opportunities) == 1


class TestReportToDict:
    def test_serialization(self) -> None:
        model = _make_populated_model()
        report = generate_wig_report(model, date(2026, 6, 1))
        data = report_to_dict(report)

        assert isinstance(data, dict)
        assert data["report_date"] == "2026-06-01"
        assert data["launch_date"] == "2026-03-20"
        assert isinstance(data["wig_arr_target"], float)
        assert isinstance(data["slot_summary"], dict)
        assert isinstance(data["monthly_projections"], list)


class TestSaveReport:
    def test_atomic_write(self, tmp_path: Path) -> None:
        model = _make_populated_model()
        report = generate_wig_report(model, date(2026, 6, 1))
        output = tmp_path / "wig_report.json"

        result = save_report(report, output)
        assert result == output
        assert output.exists()

        import json

        data = json.loads(output.read_text())
        assert data["report_date"] == "2026-06-01"

    def test_creates_parent_dirs(self, tmp_path: Path) -> None:
        model = _make_populated_model()
        report = generate_wig_report(model, date(2026, 6, 1))
        output = tmp_path / "nested" / "dir" / "report.json"

        save_report(report, output)
        assert output.exists()


class TestFormatSummary:
    def test_format_contains_key_sections(self) -> None:
        model = _make_populated_model()
        report = generate_wig_report(model, date(2026, 6, 1))
        text = format_summary(report)

        assert "WIG Status Report" in text
        assert "2026-06-01" in text
        assert "Current MRR" in text
        assert "Projected EOY MRR" in text
        assert "Founding Customer Slots" in text
        assert "Pipeline" in text
        assert "Pipeline Corp" in text

    def test_on_track_label(self) -> None:
        model = MRRProjectionModel(
            launch_date=date(2026, 3, 20),
            wig_arr_target=100.0,  # Very low target
        )
        model.add_customer(
            FoundingCustomer(
                slot_number=1,
                name="Big Corp",
                status=CustomerStatus.active,
                location_count=1000,
                start_date=date(2026, 3, 20),
            )
        )
        report = generate_wig_report(model, date(2026, 6, 1))
        text = format_summary(report)
        assert "ON TRACK" in text


class TestDailyMRRNeeded:
    def test_positive_gap(self) -> None:
        result = _daily_mrr_needed(100_000.0, 833_333.0, 200)
        expected = (833_333.0 - 100_000.0) / 200
        assert result == expected

    def test_already_exceeded(self) -> None:
        result = _daily_mrr_needed(900_000.0, 833_333.0, 200)
        assert result == 0.0

    def test_zero_days(self) -> None:
        result = _daily_mrr_needed(100_000.0, 833_333.0, 0)
        assert result == 0.0
