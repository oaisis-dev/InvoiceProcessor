"""Tests for MRR projection engine."""

from __future__ import annotations

from datetime import date

import pytest

from src.revenue.models import (
    CustomerStatus,
    FoundingCustomer,
    PipelineOpportunity,
    PipelineStage,
)
from src.revenue.projection import (
    FOUNDING_SLOT_CAP,
    MRRProjectionModel,
    _first_of_month,
    _next_month,
)


def _make_model() -> MRRProjectionModel:
    """Create a model with default launch date and WIG."""
    return MRRProjectionModel(
        launch_date=date(2026, 3, 20),
        wig_arr_target=10_000_000.0,
    )


def _make_active_customer(
    slot: int, name: str, locations: int, start: date
) -> FoundingCustomer:
    return FoundingCustomer(
        slot_number=slot,
        name=name,
        status=CustomerStatus.active,
        location_count=locations,
        start_date=start,
    )


class TestSlotManagement:
    def test_add_customer(self) -> None:
        model = _make_model()
        c = FoundingCustomer(
            slot_number=1,
            name="Test Corp",
            status=CustomerStatus.prospect,
            location_count=10,
        )
        model.add_customer(c)
        assert len(model.customers) == 1
        assert model.customers[0].name == "Test Corp"

    def test_slot_cap_enforced(self) -> None:
        model = _make_model()
        for i in range(FOUNDING_SLOT_CAP):
            model.add_customer(
                FoundingCustomer(
                    slot_number=i + 1,
                    name=f"Corp {i + 1}",
                    status=CustomerStatus.committed,
                    location_count=5,
                )
            )
        with pytest.raises(ValueError, match="cap reached"):
            model.add_customer(
                FoundingCustomer(
                    slot_number=21,
                    name="Overflow Corp",
                    status=CustomerStatus.committed,
                    location_count=5,
                )
            )

    def test_prospects_dont_count_toward_cap(self) -> None:
        model = _make_model()
        for i in range(FOUNDING_SLOT_CAP):
            model.add_customer(
                FoundingCustomer(
                    slot_number=i + 1,
                    name=f"Corp {i + 1}",
                    status=CustomerStatus.prospect,
                    location_count=5,
                )
            )
        # This should NOT raise — prospects don't fill slots
        model.add_customer(
            FoundingCustomer(
                slot_number=21,
                name="Extra Prospect",
                status=CustomerStatus.prospect,
                location_count=5,
            )
        )
        assert len(model.customers) == 21

    def test_add_pipeline_opportunity(self) -> None:
        model = _make_model()
        opp = PipelineOpportunity(
            name="Pipeline Corp",
            stage=PipelineStage.qualified,
            location_count=30,
        )
        model.add_pipeline_opportunity(opp)
        assert len(model.pipeline) == 1


class TestCommittedMRR:
    def test_active_customer_contributes(self) -> None:
        model = _make_model()
        model.add_customer(
            _make_active_customer(1, "Active Corp", 50, date(2026, 4, 1))
        )
        assert model.committed_mrr(date(2026, 5, 1)) == 5_000.0

    def test_future_start_date_excluded(self) -> None:
        model = _make_model()
        model.add_customer(
            _make_active_customer(1, "Future Corp", 50, date(2026, 7, 1))
        )
        assert model.committed_mrr(date(2026, 5, 1)) == 0.0

    def test_prospect_excluded(self) -> None:
        model = _make_model()
        model.add_customer(
            FoundingCustomer(
                slot_number=1,
                name="Prospect Corp",
                status=CustomerStatus.prospect,
                location_count=50,
                start_date=date(2026, 4, 1),
            )
        )
        assert model.committed_mrr(date(2026, 5, 1)) == 0.0

    def test_multiple_customers(self) -> None:
        model = _make_model()
        model.add_customer(_make_active_customer(1, "A", 10, date(2026, 4, 1)))
        model.add_customer(_make_active_customer(2, "B", 20, date(2026, 4, 15)))
        assert model.committed_mrr(date(2026, 5, 1)) == 3_000.0


class TestPipelineWeightedMRR:
    def test_pipeline_weighted(self) -> None:
        model = _make_model()
        model.add_pipeline_opportunity(
            PipelineOpportunity(
                name="Pipeline Corp",
                stage=PipelineStage.negotiation,
                location_count=40,
                expected_close_date=date(2026, 5, 1),
            )
        )
        # 40 * 100 * 0.75 = 3000
        assert model.pipeline_weighted_mrr(date(2026, 6, 1)) == 3_000.0

    def test_future_close_excluded(self) -> None:
        model = _make_model()
        model.add_pipeline_opportunity(
            PipelineOpportunity(
                name="Future Corp",
                stage=PipelineStage.negotiation,
                location_count=40,
                expected_close_date=date(2026, 12, 1),
            )
        )
        assert model.pipeline_weighted_mrr(date(2026, 6, 1)) == 0.0

    def test_closed_lost_excluded(self) -> None:
        model = _make_model()
        model.add_pipeline_opportunity(
            PipelineOpportunity(
                name="Lost Corp",
                stage=PipelineStage.closed_lost,
                location_count=40,
                expected_close_date=date(2026, 4, 1),
            )
        )
        assert model.pipeline_weighted_mrr(date(2026, 6, 1)) == 0.0


class TestTargetMRR:
    def test_before_launch(self) -> None:
        model = _make_model()
        assert model.target_mrr(date(2026, 1, 1)) == 0.0

    def test_at_eoy(self) -> None:
        model = _make_model()
        wig_mrr = 10_000_000.0 / 12.0
        assert model.target_mrr(date(2026, 12, 31)) == pytest.approx(wig_mrr)

    def test_midpoint_is_roughly_half(self) -> None:
        model = _make_model()
        # launch = Mar 20, EOY = Dec 31 => ~286 days total
        # midpoint ~143 days => ~Jul 10
        launch = date(2026, 3, 20)
        eoy = date(2026, 12, 31)
        total_days = (eoy - launch).days
        mid_date = date(2026, 3, 20)
        mid_date = launch
        from datetime import timedelta
        mid_date = launch + timedelta(days=total_days // 2)

        wig_mrr = 10_000_000.0 / 12.0
        target_at_mid = model.target_mrr(mid_date)
        assert target_at_mid == pytest.approx(wig_mrr * 0.5, rel=0.02)


class TestProjections:
    def test_monthly_projection_returns_points(self) -> None:
        model = _make_model()
        points = model.project_monthly()
        assert len(points) > 0
        # Should cover Apr through Dec (launch is Mar 20, first month 1st is Apr 1)
        assert points[0].date == date(2026, 4, 1)
        assert points[-1].date == date(2026, 12, 1)

    def test_daily_projection_length(self) -> None:
        model = _make_model()
        start = date(2026, 3, 20)
        end = date(2026, 3, 25)
        points = model.project_daily(start=start, end=end)
        assert len(points) == 6  # 20, 21, 22, 23, 24, 25


class TestSlotSummary:
    def test_empty_model(self) -> None:
        model = _make_model()
        summary = model.slot_summary()
        assert summary.total_slots == FOUNDING_SLOT_CAP
        assert summary.filled == 0
        assert summary.available == FOUNDING_SLOT_CAP

    def test_mixed_statuses(self) -> None:
        model = _make_model()
        model.add_customer(
            FoundingCustomer(1, "A", CustomerStatus.active, 10, start_date=date(2026, 4, 1))
        )
        model.add_customer(
            FoundingCustomer(2, "B", CustomerStatus.committed, 20)
        )
        model.add_customer(
            FoundingCustomer(3, "C", CustomerStatus.prospect, 30)
        )
        model.add_customer(
            FoundingCustomer(4, "D", CustomerStatus.churned, 5)
        )

        summary = model.slot_summary()
        assert summary.active == 1
        assert summary.committed == 1
        assert summary.prospects == 1
        assert summary.churned == 1
        assert summary.filled == 2  # active + committed
        assert summary.available == 18
        assert summary.committed_mrr == 1_000.0  # only active contributes


class TestHelpers:
    def test_first_of_month_already_first(self) -> None:
        assert _first_of_month(date(2026, 6, 1)) == date(2026, 6, 1)

    def test_first_of_month_mid_month(self) -> None:
        assert _first_of_month(date(2026, 6, 15)) == date(2026, 7, 1)

    def test_next_month(self) -> None:
        assert _next_month(date(2026, 6, 1)) == date(2026, 7, 1)

    def test_next_month_december(self) -> None:
        assert _next_month(date(2026, 12, 1)) == date(2027, 1, 1)
