"""Phase 8 — Pass 4 math consistency fixes.

Expands the deterministic math recovery beyond the Phase 5 baseline:
  - tax from rate + subtotal
  - total from subtotal + tax (baseline, retained)
  - subtotal from total - tax (baseline, retained)
  - tax from total - subtotal
  - rate from tax / subtotal (guarded to 0 < rate <= 100)
  - line_items extended_price sum vs subtotal warning (observational only)

Also verifies the fix re-runs after Pass 2 merge and Pass 3 patches so
newly-recovered amounts can unlock downstream derivations without another
LLM call.
"""

from __future__ import annotations

import logging
from unittest.mock import MagicMock

import pytest
from src.extraction.engine import ExtractionEngine, _apply_math_consistency_fix
from src.extraction.models import (
    CanonicalFieldSpec,
    OrgContext,
    build_canonical_extraction_model,
)
from src.parsing.models import ParseResult
from src.prompts.field_specific import SingleFloat


def _spec(field_key: str, section_type: str, data_type: str) -> CanonicalFieldSpec:
    return CanonicalFieldSpec(
        field_key=field_key,
        display_name=field_key.replace("_", " ").title(),
        section_type=section_type,  # type: ignore[arg-type]
        data_type=data_type,  # type: ignore[arg-type]
        aliases=[],
    )


def _dyn(**details) -> dict:
    return {
        "canonical_extraction": {"details": dict(details)},
        "line_items": [],
    }


# ---------------------------------------------------------------------------
# _apply_math_consistency_fix — new derivations
# ---------------------------------------------------------------------------


class TestMathFixDerivations:
    def test_tax_from_rate_and_subtotal(self):
        dyn = _dyn(subtotal_amount=100.0, tax_rate=10.0)
        _apply_math_consistency_fix(dyn)
        assert dyn["canonical_extraction"]["details"]["tax_amount"] == 10.0

    def test_tax_from_total_minus_subtotal(self):
        dyn = _dyn(total_amount=110.0, subtotal_amount=100.0)
        _apply_math_consistency_fix(dyn)
        assert dyn["canonical_extraction"]["details"]["tax_amount"] == 10.0

    def test_rate_from_tax_and_subtotal(self):
        dyn = _dyn(subtotal_amount=200.0, tax_amount=17.0)
        _apply_math_consistency_fix(dyn)
        # 17/200 = 8.5%
        assert dyn["canonical_extraction"]["details"]["tax_rate"] == 8.5

    def test_rate_derivation_rejects_out_of_band_values(self):
        """tax / subtotal → 500% is likely garbage; skip the derivation."""
        dyn = _dyn(subtotal_amount=1.0, tax_amount=5.0)
        _apply_math_consistency_fix(dyn)
        # Not populated — 500% guard.
        assert dyn["canonical_extraction"]["details"].get("tax_rate") is None

    def test_baseline_total_from_subtotal_and_tax_retained(self):
        """Regression — the Phase 5 case must still work after Phase 8 rewrite."""
        dyn = _dyn(subtotal_amount=100.0, tax_amount=10.0)
        _apply_math_consistency_fix(dyn)
        assert dyn["canonical_extraction"]["details"]["total_amount"] == 110.0

    def test_baseline_subtotal_from_total_minus_tax_retained(self):
        dyn = _dyn(total_amount=110.0, tax_amount=10.0)
        _apply_math_consistency_fix(dyn)
        assert dyn["canonical_extraction"]["details"]["subtotal_amount"] == 100.0

    def test_chained_derivation_from_rate_and_subtotal(self):
        """rate + subtotal alone — derive tax, then total, in one fix pass."""
        dyn = _dyn(subtotal_amount=200.0, tax_rate=10.0)
        _apply_math_consistency_fix(dyn)
        details = dyn["canonical_extraction"]["details"]
        assert details["tax_amount"] == 20.0
        assert details["total_amount"] == 220.0

    def test_does_not_overwrite_existing_values(self):
        """If the LLM already emitted an amount, the fix leaves it alone even
        when derivation would yield a different number."""
        dyn = _dyn(
            subtotal_amount=100.0,
            tax_amount=10.0,
            total_amount=999.0,  # inconsistent but present — keep it
        )
        _apply_math_consistency_fix(dyn)
        assert dyn["canonical_extraction"]["details"]["total_amount"] == 999.0

    def test_skips_when_subtotal_zero(self):
        """subtotal=0 is a valid but unhelpful value for rate-based derivation."""
        dyn = _dyn(subtotal_amount=0.0, tax_rate=10.0)
        _apply_math_consistency_fix(dyn)
        # No tax derived — would be 0.0 anyway.
        assert dyn["canonical_extraction"]["details"].get("tax_amount") is None


# ---------------------------------------------------------------------------
# Line items vs subtotal — observational warning only
# ---------------------------------------------------------------------------


class TestLineItemsVsSubtotalWarning:
    def test_warns_when_sum_diverges(self, caplog):
        dyn = {
            "canonical_extraction": {"details": {"subtotal_amount": 100.0}},
            "line_items": [
                {"canonical_extraction": {"extended_price": 50.0}},
                # Missing second line — sum = 50 vs subtotal 100
            ],
        }
        with caplog.at_level(logging.WARNING, logger="src.extraction.engine"):
            _apply_math_consistency_fix(dyn)
        assert any(
            "line_items extended_price sum" in rec.message
            for rec in caplog.records
        )

    def test_no_warning_when_within_tolerance(self, caplog):
        dyn = {
            "canonical_extraction": {"details": {"subtotal_amount": 100.0}},
            "line_items": [
                {"canonical_extraction": {"extended_price": 60.0}},
                {"canonical_extraction": {"extended_price": 40.3}},
            ],
        }
        with caplog.at_level(logging.WARNING, logger="src.extraction.engine"):
            _apply_math_consistency_fix(dyn)
        assert not any(
            "line_items extended_price sum" in rec.message
            for rec in caplog.records
        )

    def test_no_warning_when_no_extended_prices_captured(self, caplog):
        """Line items without extended_price (e.g. structural-only rows) →
        skip the warning rather than computing a meaningless zero sum."""
        dyn = {
            "canonical_extraction": {"details": {"subtotal_amount": 100.0}},
            "line_items": [
                {"canonical_extraction": {"description": "foo"}},
            ],
        }
        with caplog.at_level(logging.WARNING, logger="src.extraction.engine"):
            _apply_math_consistency_fix(dyn)
        assert not any(
            "line_items extended_price sum" in rec.message
            for rec in caplog.records
        )


# ---------------------------------------------------------------------------
# Engine integration — math fix re-runs after Pass 2 / Pass 3 mutations
# ---------------------------------------------------------------------------


def _parse_result() -> ParseResult:
    return ParseResult(
        raw_text="Invoice Acme subtotal 200 rate 10",
        elements=[], tables=[], page_count=1,
    )


def _make_instance(
    dynamic_model,
    *,
    invoice_number=None,
    invoice_date=None,
    vendor_name=None,
    currency=None,
    total_amount=None,
    subtotal=None,
    tax=None,
    tax_rate=None,
):
    details: dict = {}
    for key, value in [
        ("invoice_number", invoice_number),
        ("invoice_date", invoice_date),
        ("vendor_name", vendor_name),
        ("currency", currency),
        ("total_amount", total_amount),
        ("subtotal_amount", subtotal),
        ("tax_amount", tax),
        ("tax_rate", tax_rate),
    ]:
        if value is not None:
            details[key] = value
    return dynamic_model(
        raw_extraction={"details": []},
        canonical_extraction={
            "details": details,
            "document_type": "invoice",
            "is_invoice_confidence": 0.9,
        },
        line_items=[],
    )


class TestMathFixAfterPass3:
    @pytest.mark.asyncio
    async def test_pass3_recovered_total_unlocks_subtotal_derivation(
        self, monkeypatch
    ):
        """Pass 1 emits tax only; Pass 3 retries total_amount (a critical
        field); the re-run of the math fix after Pass 3 derives subtotal
        from total-tax without needing another LLM call."""
        specs = [
            _spec("invoice_number", "header", "text"),
            _spec("invoice_date", "header", "date"),
            _spec("vendor_name", "header", "text"),
            _spec("currency", "header", "text"),
            _spec("total_amount", "summary", "currency_amount"),
            _spec("subtotal_amount", "summary", "currency_amount"),
            _spec("tax_amount", "summary", "currency_amount"),
        ]
        dynamic_model = build_canonical_extraction_model(specs)

        pass1 = _make_instance(
            dynamic_model,
            invoice_number="INV-1",
            invoice_date="2024-01-01",
            vendor_name="Acme",
            currency="USD",
            tax=10.0,
            # total and subtotal missing → only total is critical → Pass 3 retries total
        )

        async def fake_call(prompt_template, text, schema, model=None):
            if schema.__name__ == "DynamicPerInvoiceExtraction":
                return pass1
            if schema is SingleFloat and "total amount due" in prompt_template:
                return SingleFloat(value=110.0)
            return schema(value=None)  # type: ignore[call-arg]

        engine = ExtractionEngine(
            model=MagicMock(),
            pass2_model=MagicMock(),
            quality_threshold=0,  # skip Pass 2
        )
        monkeypatch.setattr(engine, "_call_gemini_dynamic", fake_call)

        result = await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
            org_context=OrgContext(),
        )

        details = result.dynamic_result["canonical_extraction"]["details"]
        # Pass 3 patched total_amount; Phase 8 re-ran the math fix and
        # derived subtotal from total - tax without another LLM call.
        assert details["total_amount"] == 110.0
        assert details["subtotal_amount"] == 100.0
