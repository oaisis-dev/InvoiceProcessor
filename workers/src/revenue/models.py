"""Data models for MRR projection and WIG tracking."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from enum import StrEnum


class CustomerStatus(StrEnum):
    """Lifecycle state for a founding customer slot."""

    prospect = "prospect"
    committed = "committed"
    onboarding = "onboarding"
    active = "active"
    churned = "churned"


class PipelineStage(StrEnum):
    """Sales pipeline stages."""

    lead = "lead"
    qualified = "qualified"
    proposal = "proposal"
    negotiation = "negotiation"
    closed_won = "closed_won"
    closed_lost = "closed_lost"


# Default close probabilities by stage
STAGE_PROBABILITIES: dict[PipelineStage, float] = {
    PipelineStage.lead: 0.10,
    PipelineStage.qualified: 0.25,
    PipelineStage.proposal: 0.50,
    PipelineStage.negotiation: 0.75,
    PipelineStage.closed_won: 1.00,
    PipelineStage.closed_lost: 0.00,
}


@dataclass(frozen=True)
class FoundingCustomer:
    """A founding customer slot (1 of 20 cap)."""

    slot_number: int
    name: str
    status: CustomerStatus
    location_count: int
    price_per_location: float = 100.0
    start_date: date | None = None
    notes: str = ""

    @property
    def monthly_value(self) -> float:
        """MRR contribution when active."""
        return self.location_count * self.price_per_location


@dataclass(frozen=True)
class PipelineOpportunity:
    """A prospect in the sales pipeline (not yet a founding customer)."""

    name: str
    stage: PipelineStage
    location_count: int
    price_per_location: float = 100.0
    expected_close_date: date | None = None
    probability_override: float | None = None
    notes: str = ""

    @property
    def probability(self) -> float:
        """Close probability — uses override if set, else stage default."""
        if self.probability_override is not None:
            return self.probability_override
        return STAGE_PROBABILITIES.get(self.stage, 0.0)

    @property
    def weighted_monthly_value(self) -> float:
        """Probability-weighted MRR contribution."""
        return self.location_count * self.price_per_location * self.probability


@dataclass(frozen=True)
class MRRDataPoint:
    """MRR snapshot for a single date."""

    date: date
    committed_mrr: float
    pipeline_weighted_mrr: float
    target_mrr: float

    @property
    def total_projected_mrr(self) -> float:
        """Committed + probability-weighted pipeline MRR."""
        return self.committed_mrr + self.pipeline_weighted_mrr

    @property
    def gap_to_target(self) -> float:
        """Negative means behind target, positive means ahead."""
        return self.total_projected_mrr - self.target_mrr


@dataclass(frozen=True)
class SlotSummary:
    """Founding customer slot utilization summary."""

    total_slots: int
    filled: int
    prospects: int
    committed: int
    onboarding: int
    active: int
    churned: int
    available: int
    committed_mrr: float
    total_potential_mrr: float


@dataclass(frozen=True)
class WIGReport:
    """Complete WIG analysis report for a given date."""

    report_date: date
    launch_date: date
    wig_arr_target: float
    wig_mrr_target: float
    current_mrr: float
    projected_eoy_mrr: float
    gap_to_wig: float
    daily_mrr_needed: float
    days_remaining: int
    on_track: bool
    slot_summary: SlotSummary
    monthly_projections: list[MRRDataPoint] = field(default_factory=list)
    pipeline_opportunities: list[PipelineOpportunity] = field(default_factory=list)
