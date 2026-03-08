"""MRR projection engine.

Projects monthly recurring revenue from launch through end of year,
mapping founding customer slots and pipeline state against the WIG trajectory.
"""

from __future__ import annotations

import logging
from datetime import date, timedelta

from src.revenue.models import (
    CustomerStatus,
    FoundingCustomer,
    MRRDataPoint,
    PipelineOpportunity,
    PipelineStage,
    SlotSummary,
)

logger = logging.getLogger("sandman.revenue.projection")

# Constants
FOUNDING_SLOT_CAP = 20
DEFAULT_PRICE_PER_LOCATION = 100.0

# Statuses that count as "filled" (not available for new prospects)
_FILLED_STATUSES = frozenset({
    CustomerStatus.committed,
    CustomerStatus.onboarding,
    CustomerStatus.active,
})


class MRRProjectionModel:
    """Projects MRR ramp from launch through EOY against WIG target.

    Maintains founding customer slots (capped at 20) and a sales pipeline.
    Produces daily/monthly MRR projections and WIG gap analysis.
    """

    def __init__(
        self,
        *,
        launch_date: date = date(2026, 3, 20),
        wig_arr_target: float = 10_000_000.0,
        eoy_date: date | None = None,
    ) -> None:
        self._launch_date = launch_date
        self._wig_arr = wig_arr_target
        self._wig_mrr = wig_arr_target / 12.0
        self._eoy = eoy_date or date(launch_date.year, 12, 31)
        self._customers: list[FoundingCustomer] = []
        self._pipeline: list[PipelineOpportunity] = []

    # -- Slot management -------------------------------------------------------

    def add_customer(self, customer: FoundingCustomer) -> None:
        """Add a founding customer slot. Raises if cap exceeded."""
        filled = self._count_filled()
        if customer.status in _FILLED_STATUSES and filled >= FOUNDING_SLOT_CAP:
            msg = (
                f"Founding customer cap reached ({FOUNDING_SLOT_CAP}). "
                f"Cannot add '{customer.name}' as {customer.status}."
            )
            raise ValueError(msg)
        self._customers.append(customer)
        logger.info("Added founding customer slot %d: %s", customer.slot_number, customer.name)

    def add_pipeline_opportunity(self, opportunity: PipelineOpportunity) -> None:
        """Add a pipeline opportunity."""
        self._pipeline.append(opportunity)
        logger.info("Added pipeline opportunity: %s (%s)", opportunity.name, opportunity.stage)

    @property
    def customers(self) -> list[FoundingCustomer]:
        """All founding customer slots."""
        return list(self._customers)

    @property
    def pipeline(self) -> list[PipelineOpportunity]:
        """All pipeline opportunities."""
        return list(self._pipeline)

    # -- MRR calculations ------------------------------------------------------

    def committed_mrr(self, as_of: date) -> float:
        """MRR from active/onboarding customers whose start_date <= as_of."""
        total = 0.0
        for c in self._customers:
            if c.status not in (CustomerStatus.active, CustomerStatus.onboarding):
                continue
            if c.start_date is not None and c.start_date > as_of:
                continue
            total += c.monthly_value
        return total

    def pipeline_weighted_mrr(self, as_of: date) -> float:
        """Probability-weighted MRR from pipeline expected to close by as_of."""
        total = 0.0
        for opp in self._pipeline:
            if opp.stage == PipelineStage.closed_lost:
                continue
            if opp.expected_close_date is not None and opp.expected_close_date > as_of:
                continue
            total += opp.weighted_monthly_value
        return total

    def target_mrr(self, as_of: date) -> float:
        """Linear WIG target MRR for a given date.

        Ramps linearly from $0 at launch to WIG MRR at EOY.
        Returns 0 for dates before launch.
        """
        if as_of < self._launch_date:
            return 0.0
        if as_of >= self._eoy:
            return self._wig_mrr
        total_days = (self._eoy - self._launch_date).days
        elapsed = (as_of - self._launch_date).days
        return self._wig_mrr * (elapsed / total_days) if total_days > 0 else 0.0

    def mrr_data_point(self, as_of: date) -> MRRDataPoint:
        """Build a complete MRR snapshot for a single date."""
        return MRRDataPoint(
            date=as_of,
            committed_mrr=self.committed_mrr(as_of),
            pipeline_weighted_mrr=self.pipeline_weighted_mrr(as_of),
            target_mrr=self.target_mrr(as_of),
        )

    # -- Projections -----------------------------------------------------------

    def project_monthly(self) -> list[MRRDataPoint]:
        """Generate MRR data points for the 1st of each month, launch through EOY."""
        points: list[MRRDataPoint] = []
        current = _first_of_month(self._launch_date)
        while current <= self._eoy:
            points.append(self.mrr_data_point(current))
            current = _next_month(current)
        return points

    def project_daily(
        self, start: date | None = None, end: date | None = None
    ) -> list[MRRDataPoint]:
        """Generate daily MRR data points for a date range."""
        s = start or self._launch_date
        e = end or self._eoy
        points: list[MRRDataPoint] = []
        current = s
        while current <= e:
            points.append(self.mrr_data_point(current))
            current += timedelta(days=1)
        return points

    # -- Slot summary ----------------------------------------------------------

    def slot_summary(self) -> SlotSummary:
        """Summarise founding customer slot utilization."""
        counts: dict[CustomerStatus, int] = {s: 0 for s in CustomerStatus}
        committed_mrr = 0.0
        total_potential = 0.0

        for c in self._customers:
            counts[c.status] += 1
            total_potential += c.monthly_value
            if c.status in (CustomerStatus.active, CustomerStatus.onboarding):
                committed_mrr += c.monthly_value

        filled = sum(counts[s] for s in _FILLED_STATUSES)
        return SlotSummary(
            total_slots=FOUNDING_SLOT_CAP,
            filled=filled,
            prospects=counts[CustomerStatus.prospect],
            committed=counts[CustomerStatus.committed],
            onboarding=counts[CustomerStatus.onboarding],
            active=counts[CustomerStatus.active],
            churned=counts[CustomerStatus.churned],
            available=FOUNDING_SLOT_CAP - filled,
            committed_mrr=committed_mrr,
            total_potential_mrr=total_potential,
        )

    # -- Internal helpers ------------------------------------------------------

    def _count_filled(self) -> int:
        """Count slots in filled statuses."""
        return sum(1 for c in self._customers if c.status in _FILLED_STATUSES)


# -- Module-level helpers ------------------------------------------------------


def _first_of_month(d: date) -> date:
    """Return the 1st of d's month (or next month if d isn't the 1st)."""
    if d.day == 1:
        return d
    return _next_month(d.replace(day=1))


def _next_month(d: date) -> date:
    """Return the 1st of the following month."""
    if d.month == 12:
        return date(d.year + 1, 1, 1)
    return date(d.year, d.month + 1, 1)
