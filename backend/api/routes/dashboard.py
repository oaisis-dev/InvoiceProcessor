from datetime import datetime, timezone

from fastapi import APIRouter

from api.contracts.envelope import ApiResponse
from api.contracts.invoice_mappers import build_dashboard_stats
from api.contracts.invoice_models import DashboardStats
from db.connection import db

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("/stats", response_model=ApiResponse[DashboardStats])
async def get_dashboard_stats():
    """Return summary statistics for the dashboard."""
    collection = db["invoice_metadata"]

    total = collection.count_documents({})
    pending = collection.count_documents({"status": "ready_for_review"})
    approved = collection.count_documents({"status": "approved"})
    failed = collection.count_documents({"status": "failed"})
    processing = collection.count_documents({"status": "processing"})
    queued = collection.count_documents({"status": "queued"}) + collection.count_documents({"status": "pending"})
    uploaded = collection.count_documents({"status": "uploaded"})
    cancelled = collection.count_documents({"status": "cancelled"})
    exported = collection.count_documents({"status": "exported"}) + collection.count_documents({"status": "pushed_to_excel"})

    # Count invoices processed today (by _id ObjectId timestamp)
    today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    from bson import ObjectId
    today_oid = ObjectId.from_datetime(today_start)
    processed_today = collection.count_documents({"_id": {"$gte": today_oid}})

    stats = build_dashboard_stats(
        total_invoices=total,
        processed_today=processed_today,
        pending_review=pending,
        approved=approved,
        failed=failed,
        processing=processing,
        queued=queued,
        uploaded=uploaded,
        cancelled=cancelled,
        exported=exported,
    )

    return ApiResponse(data=stats)
