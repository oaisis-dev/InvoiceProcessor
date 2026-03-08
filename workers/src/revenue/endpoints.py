"""FastAPI endpoints for MRR projection and WIG reporting."""

from __future__ import annotations

import logging
from datetime import date

from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse

from src.revenue.models import (
    CustomerStatus,
    FoundingCustomer,
    PipelineOpportunity,
    PipelineStage,
)
from src.revenue.projection import MRRProjectionModel
from src.revenue.wig_tracker import format_summary, generate_wig_report, report_to_dict

logger = logging.getLogger("sandman.revenue.endpoints")

router = APIRouter(prefix="/revenue", tags=["revenue"])


def _build_demo_model() -> MRRProjectionModel:
    """Build a projection model with sample founding customers and pipeline.

    Replace with real data source (DB, state file, or Linear) in production.
    """
    model = MRRProjectionModel(
        launch_date=date(2026, 3, 20),
        wig_arr_target=10_000_000.0,
    )

    # Example founding customers — replace with real data
    sample_customers = [
        FoundingCustomer(
            slot_number=1,
            name="Fox Restaurant Group",
            status=CustomerStatus.prospect,
            location_count=100,
            start_date=date(2026, 4, 15),
        ),
        FoundingCustomer(
            slot_number=2,
            name="Twin Peaks",
            status=CustomerStatus.prospect,
            location_count=120,
            start_date=date(2026, 5, 1),
        ),
    ]
    for c in sample_customers:
        model.add_customer(c)

    return model


@router.get("/wig-report")
async def wig_report(
    as_of: date | None = Query(default=None, description="Report date (defaults to today)"),
) -> JSONResponse:
    """Generate WIG analysis report for the Tuesday data packet."""
    report_date = as_of or date.today()
    model = _build_demo_model()
    report = generate_wig_report(model, report_date)
    return JSONResponse(content=report_to_dict(report))


@router.get("/wig-summary")
async def wig_summary(
    as_of: date | None = Query(default=None, description="Report date (defaults to today)"),
) -> JSONResponse:
    """Human-readable WIG summary for briefs."""
    report_date = as_of or date.today()
    model = _build_demo_model()
    report = generate_wig_report(model, report_date)
    return JSONResponse(content={"summary": format_summary(report)})


@router.get("/mrr-projection")
async def mrr_projection(
    granularity: str = Query(default="monthly", description="'monthly' or 'daily'"),
    start: date | None = Query(default=None, description="Start date for daily projection"),
    end: date | None = Query(default=None, description="End date for daily projection"),
) -> JSONResponse:
    """Project MRR from launch through EOY."""
    model = _build_demo_model()

    if granularity == "daily":
        points = model.project_daily(start=start, end=end)
    else:
        points = model.project_monthly()

    return JSONResponse(content={
        "granularity": granularity,
        "data_points": [
            {
                "date": p.date.isoformat(),
                "committed_mrr": p.committed_mrr,
                "pipeline_weighted_mrr": p.pipeline_weighted_mrr,
                "total_projected_mrr": p.total_projected_mrr,
                "target_mrr": p.target_mrr,
                "gap": p.gap_to_target,
            }
            for p in points
        ],
    })


@router.get("/slots")
async def slot_utilization() -> JSONResponse:
    """Founding customer slot utilization."""
    model = _build_demo_model()
    summary = model.slot_summary()

    customers = [
        {
            "slot_number": c.slot_number,
            "name": c.name,
            "status": c.status,
            "location_count": c.location_count,
            "monthly_value": c.monthly_value,
            "start_date": c.start_date.isoformat() if c.start_date else None,
        }
        for c in model.customers
    ]

    return JSONResponse(content={
        "summary": {
            "total_slots": summary.total_slots,
            "filled": summary.filled,
            "available": summary.available,
            "committed_mrr": summary.committed_mrr,
            "total_potential_mrr": summary.total_potential_mrr,
        },
        "customers": customers,
    })
