from datetime import datetime, timezone

from fastapi import APIRouter

from db.connection import db

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("/stats")
async def get_dashboard_stats():
    """Return summary statistics for the dashboard."""
    collection = db["invoice_metadata"]

    total = collection.count_documents({})
    pending = collection.count_documents({"status": "ready_for_review"})
    approved = collection.count_documents({"status": "approved"})
    failed = collection.count_documents({"status": "failed"})
    processing = collection.count_documents({"status": "processing"})

    # Count invoices processed today (by _id ObjectId timestamp)
    today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    from bson import ObjectId
    today_oid = ObjectId.from_datetime(today_start)
    processed_today = collection.count_documents({"_id": {"$gte": today_oid}})

    return {
        "total_invoices": total,
        "processed_today": processed_today,
        "pending_review": pending,
        "approved": approved,
        "failed": failed,
        "processing": processing,
    }
