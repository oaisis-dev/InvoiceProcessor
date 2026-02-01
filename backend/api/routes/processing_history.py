from fastapi import APIRouter, Query

from db.connection import db

router = APIRouter(prefix="/api/processing-history", tags=["processing-history"])


@router.get("")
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
            },
        )
        .sort("_id", -1)
        .skip(skip)
        .limit(limit)
    )

    history = []
    for doc in cursor:
        doc["_id"] = str(doc["_id"])
        history.append(doc)

    return {"total": total, "skip": skip, "limit": limit, "history": history}
