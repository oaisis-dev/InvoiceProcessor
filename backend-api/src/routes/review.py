"""Invoice review correction detection — /api/invoices/{id}/save-review.

When a reviewer saves edits to an invoice, this route diffs the original
normalized values against the corrections and creates org-level recommendations.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from src.auth import OrgAuthContext, require_org_auth

router = APIRouter(tags=["review"])


def _svc(request: Request):
    return request.app.state.container.correction_detection_service


class SaveReviewBody(BaseModel):
    """Payload sent by the frontend when a reviewer saves invoice edits."""

    vendor_name: str | None = None
    original: dict[str, Any]
    corrected: dict[str, Any]


@router.post("/api/invoices/{invoice_id}/save-review")
async def save_review(
    invoice_id: str,
    body: SaveReviewBody,
    request: Request,
    auth: OrgAuthContext = Depends(require_org_auth),
):
    svc = _svc(request)
    corrections = svc.detect_and_save(
        org_id=auth.org_id,
        invoice_id=invoice_id,
        vendor_name=body.vendor_name,
        original=body.original,
        corrected=body.corrected,
    )
    return {
        "corrections_detected": len(corrections),
        "corrections": [
            {"type": c.correction_type, "details": c.details} for c in corrections
        ],
    }
