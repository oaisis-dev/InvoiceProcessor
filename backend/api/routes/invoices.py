import logging
import os
import shutil
import uuid
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse

from db.connection import db

router = APIRouter(prefix="/invoices", tags=["invoices"])

UPLOAD_DIR = "invoices/tmp"
os.makedirs(UPLOAD_DIR, exist_ok=True)

logger = logging.getLogger(__name__)


@router.post("/upload")
async def upload_invoices(files: list[UploadFile] = File(...)):
    """Accept one or more PDF files and enqueue them for processing."""
    results: list[dict[str, object]] = []

    for file in files:
        filename = file.filename or ""
        if not filename.lower().endswith(".pdf"):
            results.append({"filename": filename, "status": "rejected", "reason": "Only PDF files are accepted"})
            continue

        file_id = str(uuid.uuid4())
        safe_filename = f"{file_id}_{filename}"
        file_path = os.path.join(UPLOAD_DIR, safe_filename)

        with open(file_path, "wb") as f:
            shutil.copyfileobj(file.file, f)

        # Create initial record in MongoDB with status "uploaded"
        doc: dict[str, object] = {
            "file_id": file_id,
            "original_filename": filename,
            "stored_filename": safe_filename,
            "status": "uploaded",
            "metadata": None,
            "line_items": [],
        }
        insert_result = db["invoice_metadata"].insert_one(doc)

        results.append({
            "id": str(insert_result.inserted_id),
            "file_id": file_id,
            "filename": filename,
            "status": "uploaded",
        })

    return {"uploaded": len(results), "results": results}


@router.get("")
async def list_invoices(
    status: Optional[str] = Query(None, description="Filter by status"),
    vendor: Optional[str] = Query(None, description="Filter by vendor name"),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
):
    """List all invoices with optional filters and pagination."""
    query: dict[str, object] = {}
    if status:
        query["status"] = status
    if vendor:
        query["metadata.Vendor Information.name"] = {"$regex": vendor, "$options": "i"}

    collection = db["invoice_metadata"]
    total = collection.count_documents(query)
    cursor = collection.find(query).skip(skip).limit(limit).sort("_id", -1)

    invoices = []
    for doc in cursor:
        doc["_id"] = str(doc["_id"])
        invoices.append(doc)

    return {"total": total, "skip": skip, "limit": limit, "invoices": invoices}


@router.get("/{invoice_id}")
async def get_invoice(invoice_id: str):
    """Get a single invoice with its metadata and line items."""
    try:
        oid = ObjectId(invoice_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid invoice ID format")

    doc = db["invoice_metadata"].find_one({"_id": oid})
    if not doc:
        raise HTTPException(status_code=404, detail="Invoice not found")

    doc["_id"] = str(doc["_id"])

    # Fetch associated line items
    line_items = list(db["invoice_lineitems"].find({"invoice_id": invoice_id}))
    for item in line_items:
        item["_id"] = str(item["_id"])

    doc["line_items"] = line_items
    return doc


@router.put("/{invoice_id}")
async def update_invoice(invoice_id: str, updates: dict):
    """Update extracted invoice data (for user corrections)."""
    try:
        oid = ObjectId(invoice_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid invoice ID format")

    result = db["invoice_metadata"].update_one({"_id": oid}, {"$set": updates})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Invoice not found")

    return {"updated": True, "modified_count": result.modified_count}


@router.post("/{invoice_id}/approve")
async def approve_invoice(invoice_id: str):
    """Mark an invoice as approved after user review."""
    try:
        oid = ObjectId(invoice_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid invoice ID format")

    result = db["invoice_metadata"].update_one(
        {"_id": oid},
        {"$set": {"status": "approved"}}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Invoice not found")

    return {"approved": True, "invoice_id": invoice_id}


@router.post("/{invoice_id}/export")
async def export_invoice(invoice_id: str):
    """Export an approved invoice to Excel and return the file."""
    try:
        oid = ObjectId(invoice_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid invoice ID format")

    doc = db["invoice_metadata"].find_one({"_id": oid})
    if not doc:
        raise HTTPException(status_code=404, detail="Invoice not found")

    # Check if an Excel file already exists for this invoice
    stored_filename = doc.get("stored_filename", "")
    excel_path = os.path.join(UPLOAD_DIR, stored_filename.replace(".pdf", ".xlsx"))

    if not os.path.exists(excel_path):
        raise HTTPException(status_code=404, detail="Excel file not yet generated. Process the invoice first.")

    db["invoice_metadata"].update_one({"_id": oid}, {"$set": {"status": "pushed_to_excel"}})

    return FileResponse(
        path=excel_path,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename=f"invoice_{invoice_id}.xlsx",
    )


@router.get("/{invoice_id}/status")
async def get_invoice_status(invoice_id: str):
    """Get current processing status of an invoice."""
    try:
        oid = ObjectId(invoice_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid invoice ID format")

    doc = db["invoice_metadata"].find_one({"_id": oid}, {"status": 1})
    if not doc:
        raise HTTPException(status_code=404, detail="Invoice not found")

    return {"invoice_id": invoice_id, "status": doc.get("status", "unknown")}
