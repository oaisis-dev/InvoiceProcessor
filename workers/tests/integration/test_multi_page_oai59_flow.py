from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest
from src.domain.enums import InvoiceStatus, Source
from src.domain.models import InvoiceRecord, LineItem
from src.pipeline.steps.extract import ExtractStep
from src.pipeline.steps.repair_pricing import RepairPricingStep
from src.pipeline.steps.validate import ValidateStep
from src.ports.llm import ExtractionResult, RepairResult


def _make_invoice() -> InvoiceRecord:
    return InvoiceRecord(
        id="inv-oai59-001",
        org_id="org-001",
        status=InvoiceStatus.processing,
        source=Source.web_upload,
        original_filename="cisco-5-page.pdf",
        stored_path="invoices/inv-oai59-001/cisco-5-page.pdf",
        raw_text="multi-page raw ocr text",
        page_texts=[f"page-{i}" for i in range(1, 6)],
        confidence_scores={"ocr": 0.91},
        metadata={},
    )


def _line_item(
    sort_order: int,
    description: str,
    extended_price: float,
    unit_price: float | None = None,
) -> LineItem:
    return LineItem(
        id=f"li-{sort_order}",
        invoice_id="inv-oai59-001",
        sort_order=sort_order,
        quantity=1.0,
        description=description,
        unit_price=unit_price,
        extended_price=extended_price,
    )


@pytest.mark.asyncio
async def test_multi_page_conflicting_totals_flags_and_triggers_repair() -> None:
    extractor = AsyncMock()
    invoice_repo = MagicMock()
    line_item_repo = MagicMock()

    extractor.extract_invoice_data.return_value = ExtractionResult(
        invoice_info={
            "number": "CISCO-123",
            "date": "2026-02-26",
            "subtotal": "5,267.71",
            "tax": "50.21",
            "total": "5,266.92",
        },
        vendor_info={"name": "Cisco"},
        customer_info={"name": "Test Restaurant"},
        line_items=[
            {
                "description": "Line 1",
                "quantity": 1,
                "unit_price": 3000.0,
                "extended_price": 3000.0,
                "unit_price_confidence": 0.95,
            },
            {
                "description": "Line 2",
                "quantity": 1,
                "unit_price": 2256.0,
                "extended_price": 2256.0,
                "unit_price_confidence": 0.95,
            },
        ],
        numeric_confidence={"header": {"total": 0.72}},
        extraction_trace={"page_headers": [{"page": i} for i in range(1, 6)]},
    )
    extractor.repair_line_items.return_value = RepairResult(
        line_items=[
            {
                "description": "Line 1",
                "quantity": 1,
                "unit_price": 3000.0,
                "extended_price": 3000.0,
            },
            {
                "description": "Line 2",
                "quantity": 1,
                "unit_price": 2216.71,
                "extended_price": 2216.71,
            },
        ]
    )

    invoice = _make_invoice()
    extract_step = ExtractStep(extractor, invoice_repo, line_item_repo)
    validate_step = ValidateStep(invoice_repo, line_item_repo)
    repair_step = RepairPricingStep(extractor, invoice_repo, line_item_repo)

    await extract_step.execute(invoice)
    assert "extraction_trace" in invoice.metadata
    assert any(
        rec.get("type") == "low_confidence_value"
        for rec in invoice.metadata.get("recommendations", [])
    )

    line_item_repo.get_by_invoice_id.return_value = [
        _line_item(1, "Line 1", 3000.0),
        _line_item(2, "Line 2", 2256.0),
    ]
    await validate_step.execute(invoice)

    recs = invoice.metadata.get("recommendations", [])
    assert any(rec.get("type") == "total_mismatch" for rec in recs)
    assert await repair_step.should_run(invoice) is True

    line_item_repo.get_by_invoice_id.side_effect = [
        [_line_item(1, "Line 1", 3000.0), _line_item(2, "Line 2", 2256.0)],
        [_line_item(1, "Line 1", 3000.0), _line_item(2, "Line 2", 2216.71)],
    ]
    await repair_step.execute(invoice)

    assert invoice.metadata.get("repair_attempted") is True
    final_recs = invoice.metadata.get("recommendations", [])
    assert not any(rec.get("type") == "total_mismatch" for rec in final_recs)
    assert any(rec.get("type") == "low_confidence_value" for rec in final_recs)
