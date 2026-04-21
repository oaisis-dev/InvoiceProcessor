"""Phase 5b — engine + main.py wiring for the dynamic-schema path.

Covers:
- `ExtractionEngine.extract(field_specs=...)` runs one Gemini call with a
  dynamic Pydantic schema; `dynamic_result` is populated on success.
- Gemini failure → `dynamic_result=None` + `quality.score=0` +
  `issues=["dynamic_extraction_failed"]` so worker telemetry flags the run.
- Dynamic result shape round-trips into `PerInvoiceResult` via
  `RawExtraction`/`CanonicalExtraction`/`LineItemResult` model_validate
  (the adapter code `main.py` uses).
"""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, MagicMock

import pytest
from src.extraction.engine import (
    ExtractionEngine,
    _apply_math_consistency_fix,
)
from src.extraction.models import (
    CanonicalExtraction,
    CanonicalFieldSpec,
    ExtractionResult,
    LineItemResult,
    OrgContext,
    RawExtraction,
    build_canonical_extraction_model,
)
from src.extraction.quality import score_quality
from src.parsing.models import ParseResult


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
# engine.extract(field_specs=...) — single-pass dynamic extraction
# ---------------------------------------------------------------------------


class TestEngineDynamicBranch:
    @pytest.mark.asyncio
    async def test_dynamic_path_populates_dynamic_result_on_success(self, monkeypatch):
        specs = [
            _spec("invoice_number", "header", "text", ["Invoice #"]),
            _spec("total_amount", "summary", "currency_amount", ["Total"]),
        ]
        dynamic_model = build_canonical_extraction_model(specs)

        fake_dynamic_instance = dynamic_model(
            raw_extraction={
                "details": [
                    {"label": "Invoice #", "value": "INV-2024-0042"},
                    {"label": "Total", "value": "$100.00"},
                ],
            },
            canonical_extraction={
                "details": {"invoice_number": "INV-2024-0042", "total_amount": 100.0},
                "document_type": "invoice",
                "is_invoice_confidence": 0.96,
            },
            line_items=[],
        )

        engine = ExtractionEngine(model=MagicMock())
        mock_call = AsyncMock(return_value=fake_dynamic_instance)
        monkeypatch.setattr(engine, "_call_gemini_dynamic", mock_call)

        result = await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
            org_context=OrgContext(),
        )

        # One Gemini call — no retry.
        assert mock_call.await_count == 1
        assert isinstance(result, ExtractionResult)
        assert result.dynamic_result is not None
        assert result.quality.passes_used == 1
        assert result.quality.score == 100

        dyn = result.dynamic_result
        assert dyn["canonical_extraction"]["details"]["invoice_number"] == "INV-2024-0042"
        assert dyn["canonical_extraction"]["details"]["total_amount"] == 100.0
        # raw_extraction.details is a list of {label, value} on the dynamic
        # model; adapter in main.py folds it into dict for storage.
        header_labels = {
            entry["label"]: entry["value"]
            for entry in dyn["raw_extraction"]["details"]
        }
        assert header_labels == {
            "Invoice #": "INV-2024-0042",
            "Total": "$100.00",
        }

    @pytest.mark.asyncio
    async def test_gemini_failure_returns_none_with_zero_quality(self, monkeypatch):
        """If `_call_gemini_dynamic` returns None (timeout / parse failure),
        ExtractionResult flags the failure via quality.score=0 so the worker
        can persist a degraded invoice without the telemetry lying about it."""
        specs = [_spec("invoice_number", "header", "text")]
        engine = ExtractionEngine(model=MagicMock())
        monkeypatch.setattr(engine, "_call_gemini_dynamic", AsyncMock(return_value=None))

        result = await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
        )
        assert result.dynamic_result is None
        assert result.quality.passes_used == 1
        assert result.quality.score == 0
        assert "dynamic_extraction_failed" in result.quality.issues


# ---------------------------------------------------------------------------
# Dynamic result dict round-trips into PerInvoiceResult (what main.py does)
# ---------------------------------------------------------------------------


class TestDynamicResultRoundTrip:
    def test_dynamic_dict_validates_into_raw_canonical_line_items(self):
        """main.py takes ExtractionResult.dynamic_result (a dict dumped from the
        dynamic model) and calls model_validate on each sub-shape. This test
        exercises that exact adapter path — including the list→dict fold main.py
        does for raw_extraction before model_validate."""
        from src.main import _fold_label_pairs

        specs = [
            _spec("invoice_number", "header", "text"),
            _spec("total_amount", "summary", "currency_amount"),
            _spec("description", "line_item", "text"),
            _spec("quantity", "line_item", "number"),
        ]
        dynamic_model = build_canonical_extraction_model(specs)
        instance = dynamic_model(
            raw_extraction={
                "details": [
                    {"label": "Invoice #", "value": "INV-1"},
                    {"label": "Total", "value": "$40.00"},
                ],
            },
            canonical_extraction={
                "details": {"invoice_number": "INV-1", "total_amount": 40.0},
                "document_type": "invoice",
                "is_invoice_confidence": 0.9,
            },
            line_items=[
                {
                    "raw_extraction": [{"label": "Product", "value": "Widget"}],
                    "canonical_extraction": {"description": "Widget", "quantity": 2.0},
                }
            ],
        )
        dyn: dict[str, Any] = instance.model_dump()

        # Matches main.py's adapter: list → dict fold, then model_validate.
        raw = RawExtraction.model_validate(
            {"details": _fold_label_pairs(dyn["raw_extraction"].get("details"))},
        )
        canonical = CanonicalExtraction.model_validate(dyn["canonical_extraction"])
        line_items = [
            LineItemResult.model_validate({
                "raw_extraction": _fold_label_pairs(li.get("raw_extraction")),
                "canonical_extraction": li.get("canonical_extraction", {}),
            })
            for li in dyn["line_items"]
        ]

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


# ---------------------------------------------------------------------------
# Post-extraction safety nets — math fix + quality scoring
# ---------------------------------------------------------------------------


class TestMathConsistencyFix:
    """Deterministic Pass-4 recovery carried over from the old multi-pass
    engine. Runs after Gemini returns; no extra LLM call."""

    def test_derives_missing_total_from_subtotal_plus_tax(self):
        dyn = {
            "canonical_extraction": {
                "details": {
                    "subtotal_amount": 100.0,
                    "tax_amount": 10.0,
                    "total_amount": None,
                },
            },
        }
        _apply_math_consistency_fix(dyn)
        assert dyn["canonical_extraction"]["details"]["total_amount"] == 110.0

    def test_derives_missing_subtotal_from_total_minus_tax(self):
        dyn = {
            "canonical_extraction": {
                "details": {
                    "subtotal_amount": None,
                    "tax_amount": 10.0,
                    "total_amount": 110.0,
                },
            },
        }
        _apply_math_consistency_fix(dyn)
        assert dyn["canonical_extraction"]["details"]["subtotal_amount"] == 100.0

    def test_leaves_complete_invoice_alone(self):
        dyn = {
            "canonical_extraction": {
                "details": {
                    "subtotal_amount": 100.0,
                    "tax_amount": 10.0,
                    "total_amount": 110.0,
                },
            },
        }
        _apply_math_consistency_fix(dyn)
        # No change: all three present.
        assert dyn["canonical_extraction"]["details"]["total_amount"] == 110.0
        assert dyn["canonical_extraction"]["details"]["subtotal_amount"] == 100.0

    def test_does_not_invent_values_from_partial_data(self):
        """If both total AND subtotal are missing, don't guess."""
        dyn = {
            "canonical_extraction": {
                "details": {
                    "subtotal_amount": None,
                    "tax_amount": 10.0,
                    "total_amount": None,
                },
            },
        }
        _apply_math_consistency_fix(dyn)
        assert dyn["canonical_extraction"]["details"]["total_amount"] is None
        assert dyn["canonical_extraction"]["details"]["subtotal_amount"] is None

    def test_rounds_to_two_decimals(self):
        dyn = {
            "canonical_extraction": {
                "details": {
                    "subtotal_amount": 1.333,
                    "tax_amount": 0.667,
                    "total_amount": None,
                },
            },
        }
        _apply_math_consistency_fix(dyn)
        assert dyn["canonical_extraction"]["details"]["total_amount"] == 2.0

    def test_handles_missing_details_gracefully(self):
        """No canonical_extraction? No-op, no crash."""
        _apply_math_consistency_fix({})
        _apply_math_consistency_fix({"canonical_extraction": {}})
        _apply_math_consistency_fix({"canonical_extraction": {"details": None}})


class TestDynamicQualityScoring:
    """Real quality score on the dynamic output — flags math inconsistency and
    invalid amounts so worker telemetry is accurate."""

    def test_perfect_score_when_clean(self):
        dyn = {
            "canonical_extraction": {
                "details": {
                    "subtotal_amount": 100.0,
                    "tax_amount": 10.0,
                    "total_amount": 110.0,
                },
            },
        }
        q = score_quality(dyn)
        assert q.score == 100
        assert q.issues == []
        assert q.invalid_fields == []

    def test_math_inconsistency_penalised(self):
        dyn = {
            "canonical_extraction": {
                "details": {
                    "subtotal_amount": 100.0,
                    "tax_amount": 10.0,
                    "total_amount": 200.0,  # 100 + 10 != 200
                },
            },
        }
        q = score_quality(dyn)
        assert q.score == 90
        assert any("amount inconsistency" in issue for issue in q.issues)

    def test_negative_total_flagged_as_invalid_field(self):
        dyn = {
            "canonical_extraction": {
                "details": {
                    "total_amount": -50.0,
                },
            },
        }
        q = score_quality(dyn)
        assert q.score == 95
        assert "total_amount" in q.invalid_fields

    def test_negative_subtotal_flagged_as_invalid_field(self):
        dyn = {
            "canonical_extraction": {
                "details": {
                    "subtotal_amount": -10.0,
                },
            },
        }
        q = score_quality(dyn)
        assert q.score == 95
        assert "subtotal_amount" in q.invalid_fields

    def test_missing_fields_dont_penalise_score(self):
        """Completeness is the worker's job. Empty canonical extraction =
        quality 100 as far as OCR is concerned; worker emits recommendations."""
        dyn = {"canonical_extraction": {"details": {}}}
        q = score_quality(dyn)
        assert q.score == 100

    def test_multiple_issues_stack(self):
        dyn = {
            "canonical_extraction": {
                "details": {
                    "subtotal_amount": -100.0,
                    "tax_amount": 10.0,
                    "total_amount": 999.0,  # negative subtotal + math inconsistent
                },
            },
        }
        q = score_quality(dyn)
        # -5 (negative subtotal) -10 (math mismatch) = 85
        assert q.score == 85
        assert "subtotal_amount" in q.invalid_fields


# ---------------------------------------------------------------------------
# End-to-end: engine integrates math fix + scoring before returning
# ---------------------------------------------------------------------------


class TestEngineAppliesMathFixAndRealScore:
    @pytest.mark.asyncio
    async def test_engine_fills_missing_total_and_scores_result(self, monkeypatch):
        from unittest.mock import AsyncMock, MagicMock

        specs = [
            _spec("subtotal_amount", "summary", "currency_amount"),
            _spec("tax_amount", "summary", "currency_amount"),
            _spec("total_amount", "summary", "currency_amount"),
        ]
        dynamic_model = build_canonical_extraction_model(specs)
        # Simulate Gemini missing total_amount but emitting subtotal + tax.
        fake_instance = dynamic_model(
            raw_extraction={"details": []},
            canonical_extraction={
                "details": {
                    "subtotal_amount": 200.0,
                    "tax_amount": 20.0,
                    "total_amount": None,
                },
                "document_type": "invoice",
                "is_invoice_confidence": 0.9,
            },
            line_items=[],
        )
        engine = ExtractionEngine(model=MagicMock())
        monkeypatch.setattr(
            engine, "_call_gemini_dynamic", AsyncMock(return_value=fake_instance)
        )

        result = await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
        )

        assert result.dynamic_result is not None
        # Math fix filled in the total.
        details = result.dynamic_result["canonical_extraction"]["details"]
        assert details["total_amount"] == 220.0
        # Quality score reflects the (now-consistent) result.
        assert result.quality.score == 100
        assert result.quality.issues == []
