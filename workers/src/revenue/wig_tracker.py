"""WIG (Wildly Important Goal) tracker.

Generates the daily view Chris needs: are we on pace for $10M ARR, and by how much
are we ahead or behind? Produces the data packet for Tuesday WIG sessions.
"""

from __future__ import annotations

import json
import logging
import tempfile
from dataclasses import asdict
from datetime import date
from pathlib import Path

from src.revenue.models import WIGReport
from src.revenue.projection import MRRProjectionModel

logger = logging.getLogger("sandman.revenue.wig_tracker")


def generate_wig_report(model: MRRProjectionModel, as_of: date) -> WIGReport:
    """Build a complete WIG analysis report for a given date."""
    point = model.mrr_data_point(as_of)
    slot_summary = model.slot_summary()
    monthly = model.project_monthly()

    eoy = date(as_of.year, 12, 31)
    days_remaining = max((eoy - as_of).days, 0)

    projected_eoy = model.mrr_data_point(eoy)
    gap = projected_eoy.total_projected_mrr - model.target_mrr(eoy)

    daily_needed = _daily_mrr_needed(
        current_mrr=point.total_projected_mrr,
        target_mrr=model.target_mrr(eoy),
        days_remaining=days_remaining,
    )

    on_track = gap >= 0

    return WIGReport(
        report_date=as_of,
        launch_date=model._launch_date,
        wig_arr_target=model._wig_arr,
        wig_mrr_target=model._wig_mrr,
        current_mrr=point.total_projected_mrr,
        projected_eoy_mrr=projected_eoy.total_projected_mrr,
        gap_to_wig=gap,
        daily_mrr_needed=daily_needed,
        days_remaining=days_remaining,
        on_track=on_track,
        slot_summary=slot_summary,
        monthly_projections=monthly,
        pipeline_opportunities=list(model.pipeline),
    )


def report_to_dict(report: WIGReport) -> dict:
    """Serialize a WIG report to a JSON-compatible dict."""
    data = asdict(report)
    # Convert date objects to ISO strings
    _convert_dates(data)
    return data


def save_report(report: WIGReport, output_path: Path) -> Path:
    """Atomically write a WIG report to a JSON file."""
    data = report_to_dict(report)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    fd, tmp = tempfile.mkstemp(
        dir=str(output_path.parent),
        suffix=".tmp",
    )
    try:
        with open(fd, "w") as f:
            json.dump(data, f, indent=2, default=str)
        Path(tmp).replace(output_path)
    except Exception:
        Path(tmp).unlink(missing_ok=True)
        raise

    logger.info("WIG report saved to %s", output_path)
    return output_path


def format_summary(report: WIGReport) -> str:
    """Human-readable WIG summary for briefs and sessions."""
    status = "ON TRACK" if report.on_track else "OFF TRACK"
    gap_direction = "ahead" if report.gap_to_wig >= 0 else "behind"
    lines = [
        f"WIG Status Report — {report.report_date.isoformat()}",
        f"{'=' * 50}",
        f"Status: {status}",
        f"",
        f"Current MRR:        ${report.current_mrr:>12,.2f}",
        f"Today's Target:     ${report.slot_summary.committed_mrr:>12,.2f} committed",
        f"Projected EOY MRR:  ${report.projected_eoy_mrr:>12,.2f}",
        f"WIG MRR Target:     ${report.wig_mrr_target:>12,.2f}",
        f"Gap:                ${abs(report.gap_to_wig):>12,.2f} {gap_direction}",
        f"Daily MRR Needed:   ${report.daily_mrr_needed:>12,.2f}/day",
        f"Days Remaining:     {report.days_remaining:>12d}",
        f"",
        f"Founding Customer Slots ({report.slot_summary.filled}/{report.slot_summary.total_slots})",
        f"{'-' * 50}",
        f"  Active:     {report.slot_summary.active}",
        f"  Onboarding: {report.slot_summary.onboarding}",
        f"  Committed:  {report.slot_summary.committed}",
        f"  Prospects:  {report.slot_summary.prospects}",
        f"  Churned:    {report.slot_summary.churned}",
        f"  Available:  {report.slot_summary.available}",
        f"  Committed MRR:    ${report.slot_summary.committed_mrr:>10,.2f}",
        f"  Potential MRR:    ${report.slot_summary.total_potential_mrr:>10,.2f}",
    ]

    if report.pipeline_opportunities:
        lines.append("")
        lines.append("Pipeline")
        lines.append(f"{'-' * 50}")
        for opp in report.pipeline_opportunities:
            weighted = opp.weighted_monthly_value
            lines.append(
                f"  {opp.name:<25s} {opp.stage:<15s} "
                f"${weighted:>8,.0f}/mo ({opp.probability:.0%})"
            )

    return "\n".join(lines)


# -- Private helpers -----------------------------------------------------------


def _daily_mrr_needed(
    current_mrr: float, target_mrr: float, days_remaining: int
) -> float:
    """Calculate daily MRR growth needed to hit target."""
    if days_remaining <= 0:
        return 0.0
    remaining_gap = target_mrr - current_mrr
    if remaining_gap <= 0:
        return 0.0
    return remaining_gap / days_remaining


def _convert_dates(obj: dict | list | object) -> None:
    """Recursively convert date objects to ISO strings in a dict."""
    if isinstance(obj, dict):
        for key, value in obj.items():
            if isinstance(value, date):
                obj[key] = value.isoformat()
            elif isinstance(value, (dict, list)):
                _convert_dates(value)
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            if isinstance(item, date):
                obj[i] = item.isoformat()
            elif isinstance(item, (dict, list)):
                _convert_dates(item)
