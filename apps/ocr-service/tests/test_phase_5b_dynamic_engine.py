"""Phase 5b — engine + main.py wiring for the dynamic-schema path.

Covers:
- `ExtractionEngine.extract(..., field_specs=...)` takes the dynamic branch:
  single pass, no multi-pass retry, `dynamic_result` populated on
  `ExtractionResult`; `data` is an empty InvoiceExtraction placeholder.
- `extract()` without `field_specs` still runs the multi-pass hardcoded path.
- Dynamic result shape round-trips into `PerInvoiceResult` via
  `RawExtraction`/`CanonicalExtraction`/`LineItemResult` model_validate
  (the adapter code `main.py` uses).
"""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, MagicMock

import pytest
from src.extraction.engine import ExtractionEngine
from src.extraction.models import (
    CanonicalExtraction,
    CanonicalFieldSpec,
    ExtractionResult,
    InvoiceExtraction,
    LineItemResult,
    OrgContext,
    RawExtraction,
    build_canonical_extraction_model,
)
from src.parsing.unstructured_parser import ParseResult


def _spec(field_key: str, section_type: str, data_type: str, aliases=None) -> CanonicalFieldSpec:
    return CanonicalFieldSpec(
        field_key=field_key,
        display_name=field_key.replace("_", " ").title(),
        section_type=section_type,  # type: ignore[arg-type]
        data_type=data_type,  # type: ignore[arg-type]
        aliases=aliases or [],
    )


def _parse_result() -> ParseResult:
    return ParseResult(
        raw_text="Invoice No. INV-1  Total $100.00",
        elements=[],
        tables=[],
        page_count=1,
    )


# ---------------------------------------------------------------------------
# engine.extract(field_specs=...) takes the dynamic single-pass branch
# ---------------------------------------------------------------------------


class TestEngineDynamicBranch:
    @pytest.mark.asyncio
    async def test_dynamic_path_single_pass_populates_dynamic_result(self, monkeypatch):
        """With `field_specs`, engine runs ONE pass and returns the dynamic
        payload under `dynamic_result`, not via InvoiceExtraction."""
        specs = [
            _spec("invoice_number", "header", "text", ["Invoice #"]),
            _spec("total_amount", "summary", "currency_amount", ["Total"]),
        ]
        dynamic_model = build_canonical_extraction_model(specs)

        # Simulate the Gemini call: directly return a dynamic-model instance
        # shaped like what Gemini would emit for this spec list.
        fake_dynamic_instance = dynamic_model(
            raw_extraction={
                "details": {"Invoice #": "INV-2024-0042", "Total": "$100.00"}
            },
            canonical_extraction={
                "details": {"invoice_number": "INV-2024-0042", "total_amount": 100.0},
                "document_type": "invoice",
                "is_invoice_confidence": 0.96,
            },
            line_items=[],
        )

        engine = ExtractionEngine(
            primary_model=MagicMock(),
            fallback_model=MagicMock(),
            max_passes=4,
        )
        mock_call = AsyncMock(return_value=fake_dynamic_instance)
        monkeypatch.setattr(engine, "_call_gemini_dynamic", mock_call)

        result = await engine.extract(
            parse_result=_parse_result(),
            org_context=OrgContext(),
            field_specs=specs,
        )

        # One Gemini call — no retry.
        assert mock_call.await_count == 1
        assert isinstance(result, ExtractionResult)
        assert result.dynamic_result is not None
        assert result.quality.passes_used == 1
        # `data` stays as an empty InvoiceExtraction placeholder on the dynamic branch.
        assert isinstance(result.data, InvoiceExtraction)
        assert result.data.invoice_number is None

        dyn = result.dynamic_result
        assert dyn["canonical_extraction"]["details"]["invoice_number"] == "INV-2024-0042"
        assert dyn["canonical_extraction"]["details"]["total_amount"] == 100.0
        assert dyn["raw_extraction"]["details"] == {
            "Invoice #": "INV-2024-0042",
            "Total": "$100.00",
        }

    @pytest.mark.asyncio
    async def test_dynamic_path_gemini_failure_returns_none_dynamic_result(self, monkeypatch):
        """If `_call_gemini_dynamic` returns None (timeout / parse failure),
        the engine still returns an ExtractionResult — with `dynamic_result=None`
        — so the worker can persist a degraded invoice."""
        specs = [_spec("invoice_number", "header", "text")]
        engine = ExtractionEngine(
            primary_model=MagicMock(),
            fallback_model=MagicMock(),
        )
        monkeypatch.setattr(engine, "_call_gemini_dynamic", AsyncMock(return_value=None))

        result = await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
        )
        assert result.dynamic_result is None
        assert result.quality.passes_used == 1
        # Quality signals failure so worker telemetry doesn't lie about success.
        assert result.quality.score == 0
        assert "dynamic_extraction_failed" in result.quality.issues

    @pytest.mark.asyncio
    async def test_hardcoded_path_when_field_specs_absent(self, monkeypatch):
        """No `field_specs` → engine runs the existing multi-pass hardcoded
        `InvoiceExtraction` flow and never touches `_call_gemini_dynamic`."""
        engine = ExtractionEngine(
            primary_model=MagicMock(),
            fallback_model=MagicMock(),
            max_passes=1,  # Exit after Pass 1 for test speed.
            quality_threshold=0,  # Treat any response as "good enough".
        )

        fake_invoice = InvoiceExtraction(invoice_number="INV-OLD", total_amount=50.0)
        mock_hardcoded = AsyncMock(return_value=fake_invoice)
        monkeypatch.setattr(engine, "_call_gemini", mock_hardcoded)

        mock_dynamic = AsyncMock()
        monkeypatch.setattr(engine, "_call_gemini_dynamic", mock_dynamic)

        result = await engine.extract(
            parse_result=_parse_result(),
            # No field_specs.
        )

        # Hardcoded branch hit — dynamic branch NOT hit.
        assert mock_hardcoded.await_count >= 1
        assert mock_dynamic.await_count == 0
        assert result.dynamic_result is None
        assert result.data.invoice_number == "INV-OLD"


# ---------------------------------------------------------------------------
# Dynamic result dict round-trips into PerInvoiceResult (what main.py does)
# ---------------------------------------------------------------------------


class TestDynamicResultRoundTrip:
    def test_dynamic_dict_validates_into_raw_canonical_line_items(self):
        """main.py takes ExtractionResult.dynamic_result (a dict dumped from the
        dynamic model) and calls model_validate on each sub-shape. This test
        exercises that exact adapter path without spinning up the engine."""
        specs = [
            _spec("invoice_number", "header", "text"),
            _spec("total_amount", "summary", "currency_amount"),
            _spec("description", "line_item", "text"),
            _spec("quantity", "line_item", "number"),
        ]
        dynamic_model = build_canonical_extraction_model(specs)
        instance = dynamic_model(
            raw_extraction={
                "details": {"Invoice #": "INV-1", "Total": "$40.00"}
            },
            canonical_extraction={
                "details": {"invoice_number": "INV-1", "total_amount": 40.0},
                "document_type": "invoice",
                "is_invoice_confidence": 0.9,
            },
            line_items=[
                {
                    "raw_extraction": {"Product": "Widget"},
                    "canonical_extraction": {"description": "Widget", "quantity": 2.0},
                }
            ],
        )
        dyn: dict[str, Any] = instance.model_dump()

        # The three lines main.py runs on the dynamic branch.
        raw = RawExtraction.model_validate(dyn["raw_extraction"])
        canonical = CanonicalExtraction.model_validate(dyn["canonical_extraction"])
        line_items = [LineItemResult.model_validate(li) for li in dyn["line_items"]]

        assert raw.details == {"Invoice #": "INV-1", "Total": "$40.00"}
        # extra='allow' lets user-driven keys survive into the static model.
        assert canonical.details.model_dump()["invoice_number"] == "INV-1"
        assert canonical.details.model_dump()["total_amount"] == 40.0
        assert canonical.document_type == "invoice"
        assert canonical.is_invoice_confidence == 0.9
        assert len(line_items) == 1
        assert line_items[0].raw_extraction == {"Product": "Widget"}
        canon_line = line_items[0].canonical_extraction.model_dump()
        assert canon_line["description"] == "Widget"
        assert canon_line["quantity"] == 2.0
