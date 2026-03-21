"""Simulate the pipeline for a specific PDF file.

Runs the real pipeline step logic (should_run + execute) with mocked
DB repos but real detection logic, printing a trace of what happens.

Usage:
    python -m tests.scripts.simulate_pipeline
"""

from __future__ import annotations

import asyncio
from typing import Any
from unittest.mock import MagicMock

from src.domain.enums import InvoiceStatus, Source
from src.domain.models import InvoiceRecord
from src.pipeline.steps.classify import ClassifyStep
from src.pipeline.steps.duplicate_check import DuplicateCheckStep
from src.pipeline.steps.validate import ValidateStep
from src.pipeline.steps.verify_document import VerifyDocumentStep

# -- Simulated OCR text for the OAISIS Doctrine PDF --
# In a real pipeline, OCR would extract this. We paste the actual content.
# fmt: off
SIMULATED_OCR_TEXT = (
    "OAISIS Operating Doctrine v2 | Team Briefing CONFIDENTIAL\n"
    "OAISIS OPERATING DOCTRINE v2\n"
    "Team Briefing | February 2026 | CONFIDENTIAL\n"
    "WIG: $0 -> $10M ARR by December 31, 2026\n"
    "\n"
    "1. Why We Exist & How We Win\n"
    "OAISIS guides people into the Age of Intelligence.\n"
    "\n"
    "2. Revenue Architecture\n"
    "Two tracks. Invoice Intelligence is always the priority.\n"
    "\n"
    "3. Team Structure & Roles\n"
    "Flat. Four people.\n"
    "\n"
    "4. The Eight Guardrails\n"
    "Hard limits that protect the compounding thesis.\n"
    "\n"
    "5. How We Measure\n"
    "TTFV -- The North Star\n"
    "\n"
    "6. Sandman & the Engineering Multiplier\n"
    "Sandman is the operational nervous system.\n"
    "\n"
    "7. Cadence & Meetings\n"
    "Total weekly meeting time: 2 hours 15 minutes maximum.\n"
    "\n"
    "8. The Non-Negotiables\n"
    "Twenty rules. No exceptions. OAISIS compounds.\n"
)
# fmt: on

# -- Simulated LLM extraction result for this non-invoice document --
SIMULATED_EXTRACTION_METADATA: dict[str, Any] = {
    "Invoice Information": {
        "number": None,
        "date": None,
        "total": None,
    },
    "Vendor Information": {
        "name": None,
    },
    "Customer Information": {
        "name": None,
    },
    "document_type": "other",
    "is_invoice_confidence": 0.02,
}

NON_INVOICE_TYPES = {
    "receipt",
    "packing_slip",
    "purchase_order",
    "menu",
    "statement",
    "credit_memo",
    "other",
}


def _make_mock_repos() -> tuple[MagicMock, MagicMock]:
    invoice_repo = MagicMock()
    line_item_repo = MagicMock()
    line_item_repo.has_classified_items.return_value = False
    return invoice_repo, line_item_repo


def _print_header(text: str) -> None:
    print(f"\n{'=' * 60}")
    print(f"  {text}")
    print(f"{'=' * 60}")


def _print_step(name: str, ran: bool, detail: str = "") -> None:
    icon = "RAN" if ran else "SKIPPED"
    suffix = f" -- {detail}" if detail else ""
    print(f"  [{icon}] {name}{suffix}")


async def simulate() -> None:
    _print_header(
        "PIPELINE SIMULATION: OAISIS Doctrine v2 Team Brief.pdf"
    )

    print("\n  File: OAISIS Doctrine v2 Team Brief.docx.pdf")
    print("  Pages: 3")
    print("  Size: 131.7 KB")
    print("  Content: Company operating doctrine (NOT an invoice)")

    invoice = InvoiceRecord(
        id="sim-001",
        org_id="org-001",
        status=InvoiceStatus.processing,
        source=Source.web_upload,
        original_filename="OAISIS Doctrine v2 Team Brief.docx.pdf",
        stored_path="invoices/sim-001/doctrine.pdf",
        raw_text=SIMULATED_OCR_TEXT,
        metadata=SIMULATED_EXTRACTION_METADATA,
        vendor_name=None,
        invoice_number=None,
        total_amount=None,
    )

    invoice_repo, line_item_repo = _make_mock_repos()

    steps: list[tuple[str, Any]] = [
        ("RotatePdfStep", None),
        ("OcrStep", None),
        ("ExtractStep", None),
        ("VerifyDocumentStep", VerifyDocumentStep(invoice_repo)),
        ("DuplicateCheckStep", DuplicateCheckStep(invoice_repo)),
        (
            "ClassifyStep",
            ClassifyStep(MagicMock(), line_item_repo, MagicMock()),
        ),
        ("ValidateStep", ValidateStep(invoice_repo, line_item_repo)),
    ]

    _print_header("STEP-BY-STEP TRACE")

    _print_step("RotatePdfStep", True, "page orientation corrected")
    _print_step(
        "OcrStep",
        True,
        f"extracted {len(SIMULATED_OCR_TEXT)} chars",
    )
    _print_step(
        "ExtractStep",
        True,
        "LLM extraction completed (type=other, conf=0.02)",
    )

    for name, step in steps:
        if step is None:
            continue

        should = await step.should_run(invoice)
        if should:
            invoice = await step.execute(invoice)
            detail = ""
            if name == "VerifyDocumentStep":
                if invoice.is_non_invoice:
                    rec = invoice.metadata.get(
                        "non_invoice_recommendation", {}
                    )
                    detail = (
                        f"FLAGGED: {rec.get('message', '')}"
                    )
                else:
                    detail = "verified as invoice"
            _print_step(name, True, detail)
        else:
            reason = (
                "is_non_invoice=True"
                if invoice.is_non_invoice
                else "already done"
            )
            _print_step(name, False, reason)

    _print_header("FINAL INVOICE STATE")
    print(f"  is_non_invoice:    {invoice.is_non_invoice}")
    print(f"  status:            {invoice.status.value}")
    print(f"  vendor_name:       {invoice.vendor_name}")
    print(f"  invoice_number:    {invoice.invoice_number}")
    print(f"  total_amount:      {invoice.total_amount}")

    rec = invoice.metadata.get("non_invoice_recommendation", {})
    if rec:
        _print_header("NON-INVOICE RECOMMENDATION (UI banner)")
        print(f"  type:         {rec.get('type')}")
        print(f"  document_type:{rec.get('document_type')}")
        print(f"  message:      {rec.get('message')}")

    _print_header("DETECTION SIGNALS")
    doc_type = str(
        invoice.metadata.get("document_type", "invoice")
    ).lower()
    confidence = float(
        invoice.metadata.get("is_invoice_confidence", 1.0)
    )
    inv_info = invoice.metadata.get("Invoice Information", {})
    vnd_info = invoice.metadata.get("Vendor Information", {})

    s1 = "HIT" if doc_type in NON_INVOICE_TYPES else "MISS"
    print(f"  Signal 1 (LLM type): '{doc_type}' -> {s1}")
    s2 = "HIT (<0.3)" if confidence < 0.3 else "MISS"
    print(f"  Signal 2 (low conf): {confidence} -> {s2}")
    has_fields = (
        bool(inv_info.get("number"))
        or bool(inv_info.get("total"))
        or bool(vnd_info.get("name"))
        or bool(inv_info.get("date"))
    )
    s3 = "MISS" if has_fields else "HIT (all missing)"
    print(f"  Signal 3 (heuristic): fields={has_fields} -> {s3}")

    _print_header("WHAT THE USER SEES")
    if invoice.is_non_invoice:
        print('  Orange banner: "Not an invoice"')
        dt = rec.get("document_type", "unknown").replace("_", " ")
        print(f"  Detected as: {dt}")
        print("  Button: [Keep as Invoice]")
        print("  Steps skipped: DuplicateCheck, Classify, Validate")
    else:
        print("  Normal invoice review page -- no banner")

    print()


if __name__ == "__main__":
    asyncio.run(simulate())
