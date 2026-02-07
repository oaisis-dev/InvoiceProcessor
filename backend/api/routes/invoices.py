import logging
import os
import shutil
import uuid
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse

from api.contracts.envelope import ApiMeta, ApiResponse, PaginationMeta
from api.contracts.invoice_mappers import (
    normalize_status,
    to_invoice_detail,
    to_invoice_status_payload,
    to_invoice_summary,
)
from api.contracts.invoice_models import (
    ApproveResult,
    InvoiceDetail,
    InvoiceStatus,
    InvoiceStatusPayload,
    InvoiceSummary,
    UpdateResult,
    UploadResult,
    UploadResultItem,
)
from db.connection import db

router = APIRouter(prefix="/invoices", tags=["invoices"])

UPLOAD_DIR = "invoices/tmp"
os.makedirs(UPLOAD_DIR, exist_ok=True)

logger = logging.getLogger(__name__)


@router.post("/upload", response_model=ApiResponse[UploadResult])
async def upload_invoices(files: list[UploadFile] = File(...)):
    """Accept one or more PDF files and enqueue them for processing."""
    results: list[UploadResultItem] = []
    accepted = 0
    rejected = 0

    for file in files:
        filename = file.filename or ""
        if not filename.lower().endswith(".pdf"):
            rejected += 1
            results.append(
                UploadResultItem(
                    filename=filename,
                    status=InvoiceStatus.failed,
                    reason="Only PDF files are accepted",
                )
            )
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

        accepted += 1
        results.append(
            UploadResultItem(
                id=str(insert_result.inserted_id),
                file_id=file_id,
                filename=filename,
                status=InvoiceStatus.uploaded,
            )
        )

    payload = UploadResult(accepted=accepted, rejected=rejected, results=results)
    return ApiResponse(data=payload)


@router.get("", response_model=ApiResponse[list[InvoiceSummary]])
async def list_invoices(
    status: Optional[str] = Query(None, description="Filter by status"),
    vendor: Optional[str] = Query(None, description="Filter by vendor name"),
    search: Optional[str] = Query(None, description="Search invoice number or vendor"),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
):
    """List all invoices with optional filters and pagination."""
    collection = db["invoice_metadata"]
    cursor = collection.find({}).sort("_id", -1)
    docs = list(cursor)

    status_filter: InvoiceStatus | None = None
    if status:
        try:
            status_filter = InvoiceStatus(status)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid status filter")

    if status_filter:
        docs = [doc for doc in docs if normalize_status(doc.get("status")) == status_filter]

    if vendor:
        vendor_lower = vendor.lower()
        docs = [
            doc
            for doc in docs
            if vendor_lower in str(doc.get("metadata", {}).get("Vendor Information", {}).get("name", "")).lower()
        ]

    if search:
        query = search.lower()
        filtered = []
        for doc in docs:
            vendor_name = str(doc.get("metadata", {}).get("Vendor Information", {}).get("name", "")).lower()
            invoice_number = str(doc.get("metadata", {}).get("Invoice Information", {}).get("number", "")).lower()
            if query in vendor_name or query in invoice_number:
                filtered.append(doc)
        docs = filtered

    total = len(docs)
    page_docs = docs[skip : skip + limit]
    invoices = [to_invoice_summary(doc) for doc in page_docs]

    meta = ApiMeta(
        pagination=PaginationMeta(
            total=total,
            skip=skip,
            limit=limit,
            has_more=skip + limit < total,
        )
    )

    return ApiResponse(data=invoices, meta=meta)


@router.get("/{invoice_id}", response_model=ApiResponse[InvoiceDetail])
async def get_invoice(invoice_id: str):
    """Get a single invoice with its metadata and line items."""
    try:
        oid = ObjectId(invoice_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid invoice ID format")

    doc = db["invoice_metadata"].find_one({"_id": oid})
    if not doc:
        raise HTTPException(status_code=404, detail="Invoice not found")

    # Fetch associated line items
    line_items = list(db["invoice_lineitems"].find({"invoice_id": invoice_id}))
    for item in line_items:
        item["_id"] = str(item["_id"])

    detail = to_invoice_detail(doc, line_items)
    return ApiResponse(data=detail)


@router.put("/{invoice_id}", response_model=ApiResponse[UpdateResult])
async def update_invoice(invoice_id: str, updates: dict):
    """Update extracted invoice data (for user corrections)."""
    try:
        oid = ObjectId(invoice_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid invoice ID format")

    result = db["invoice_metadata"].update_one({"_id": oid}, {"$set": updates})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Invoice not found")

    payload = UpdateResult(updated=True, modified_count=result.modified_count)
    return ApiResponse(data=payload)


@router.post("/{invoice_id}/approve", response_model=ApiResponse[ApproveResult])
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

    payload = ApproveResult(id=invoice_id, status=InvoiceStatus.approved)
    return ApiResponse(data=payload)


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

    db["invoice_metadata"].update_one({"_id": oid}, {"$set": {"status": "exported"}})

    return FileResponse(
        path=excel_path,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename=f"invoice_{invoice_id}.xlsx",
    )


@router.get("/{invoice_id}/status", response_model=ApiResponse[InvoiceStatusPayload])
async def get_invoice_status(invoice_id: str):
    """Get current processing status of an invoice."""
    try:
        oid = ObjectId(invoice_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid invoice ID format")

    doc = db["invoice_metadata"].find_one({"_id": oid}, {"status": 1})
    if not doc:
        raise HTTPException(status_code=404, detail="Invoice not found")

    payload = to_invoice_status_payload(doc, invoice_id)
    return ApiResponse(data=payload)
