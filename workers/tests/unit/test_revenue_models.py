"""Tests for revenue data models."""

from __future__ import annotations

from datetime import date

import pytest

from src.revenue.models import (
    CustomerStatus,
    FoundingCustomer,
    MRRDataPoint,
    PipelineOpportunity,
    PipelineStage,
    SlotSummary,
    STAGE_PROBABILITIES,
)


class TestFoundingCustomer:
    def test_monthly_value(self) -> None:
        c = FoundingCustomer(
            slot_number=1,
            name="Test Corp",
            status=CustomerStatus.active,
            location_count=50,
            price_per_location=100.0,
        )
        assert c.monthly_value == 5_000.0

    def test_monthly_value_custom_price(self) -> None:
        c = FoundingCustomer(
            slot_number=1,
            name="Premium Corp",
            status=CustomerStatus.active,
            location_count=10,
            price_per_location=200.0,
        )
        assert c.monthly_value == 2_000.0

    def test_monthly_value_zero_locations(self) -> None:
        c = FoundingCustomer(
            slot_number=1,
            name="Empty Corp",
            status=CustomerStatus.prospect,
            location_count=0,
        )
        assert c.monthly_value == 0.0


class TestPipelineOpportunity:
    def test_probability_from_stage(self) -> None:
        opp = PipelineOpportunity(
            name="Lead Corp",
            stage=PipelineStage.lead,
            location_count=20,
        )
        assert opp.probability == STAGE_PROBABILITIES[PipelineStage.lead]

    def test_probability_override(self) -> None:
        opp = PipelineOpportunity(
            name="Special Corp",
            stage=PipelineStage.lead,
            location_count=20,
            probability_override=0.80,
        )
        assert opp.probability == 0.80

    def test_weighted_monthly_value(self) -> None:
        opp = PipelineOpportunity(
            name="Negotiation Corp",
            stage=PipelineStage.negotiation,
            location_count=40,
            price_per_location=100.0,
        )
        # 40 * 100 * 0.75 = 3000
        assert opp.weighted_monthly_value == 3_000.0

    def test_closed_won_probability(self) -> None:
        opp = PipelineOpportunity(
            name="Won Corp",
            stage=PipelineStage.closed_won,
            location_count=10,
        )
        assert opp.probability == 1.0
        assert opp.weighted_monthly_value == 1_000.0

    def test_closed_lost_probability(self) -> None:
        opp = PipelineOpportunity(
            name="Lost Corp",
            stage=PipelineStage.closed_lost,
            location_count=10,
        )
        assert opp.probability == 0.0
        assert opp.weighted_monthly_value == 0.0


class TestMRRDataPoint:
    def test_total_projected_mrr(self) -> None:
        point = MRRDataPoint(
            date=date(2026, 6, 1),
            committed_mrr=10_000.0,
            pipeline_weighted_mrr=5_000.0,
            target_mrr=20_000.0,
        )
        assert point.total_projected_mrr == 15_000.0

    def test_gap_behind(self) -> None:
        point = MRRDataPoint(
            date=date(2026, 6, 1),
            committed_mrr=10_000.0,
            pipeline_weighted_mrr=5_000.0,
            target_mrr=20_000.0,
        )
        assert point.gap_to_target == -5_000.0

    def test_gap_ahead(self) -> None:
        point = MRRDataPoint(
            date=date(2026, 6, 1),
            committed_mrr=20_000.0,
            pipeline_weighted_mrr=5_000.0,
            target_mrr=20_000.0,
        )
        assert point.gap_to_target == 5_000.0
