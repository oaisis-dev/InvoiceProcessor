from fastapi import APIRouter, Query

from api.contracts.envelope import ApiMeta, ApiResponse, PaginationMeta
from api.contracts.invoice_mappers import to_processing_history_record
from api.contracts.invoice_models import ProcessingHistoryRecord
from db.connection import db

router = APIRouter(prefix="/api/processing-history", tags=["processing-history"])


@router.get("", response_model=ApiResponse[list[ProcessingHistoryRecord]])
async def get_processing_history(
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
):
    """Return paginated processing history from invoice records."""
    collection = db["invoice_metadata"]

    total = collection.count_documents({})
    cursor = (
        collection.find(
            {},
            {
                "_id": 1,
                "original_filename": 1,
                "status": 1,
                "metadata.Vendor Information.name": 1,
                "metadata.Invoice Information.number": 1,
                "metadata.Invoice Information.date": 1,
                "metadata.Invoice Information.total": 1,
            },
        )
        .sort("_id", -1)
        .skip(skip)
        .limit(limit)
    )

    history = [to_processing_history_record(doc) for doc in cursor]

    meta = ApiMeta(
        pagination=PaginationMeta(
            total=total,
            skip=skip,
            limit=limit,
            has_more=skip + limit < total,
        )
    )

    return ApiResponse(data=history, meta=meta)
