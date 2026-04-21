"""Phase 6 — Pass 2 CoT retry with format detection and dual model.

Covers:
- When Pass 1 quality >= threshold → no Pass 2 fires (single call).
- When Pass 1 quality < threshold → Pass 2 fires against the secondary model
  with CoT + format hints; merged result replaces Pass 1; passes_used == 2.
- Pass 2 retry failure → keeps Pass 1 result + score; passes_used stays at 1.
- Format detection reads currency off the dynamic dict (not the old
  InvoiceExtraction model) and degrades gracefully when absent.
- Prompt factory honours `use_cot` + `detected_format` flags.
"""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest
from src.extraction.engine import ExtractionEngine
from src.extraction.models import (
    CanonicalFieldSpec,
    OrgContext,
    QualityScore,
    build_canonical_extraction_model,
)
from src.extraction.quality import confidence_weighted_merge
from src.parsing.models import ParseResult
from src.prompts.factory import create_invoice_prompt
from src.prompts.format_detection import (
    DocumentFormat,
    detect_format,
    format_hints_for,
)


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
# Format detection on the dynamic dict
# ---------------------------------------------------------------------------


class TestDetectFormat:
    def test_european_currency_sets_european_number_and_date_format(self):
        dyn = {"canonical_extraction": {"details": {"currency": "EUR"}}}
        fmt = detect_format(dyn)
        assert fmt.number_format == "european"
        assert fmt.date_format == "european"
        assert fmt.tax_term == "vat"
        assert fmt.currency == "EUR"

    def test_us_currency_defaults_us_format_and_sales_tax(self):
        dyn = {"canonical_extraction": {"details": {"currency": "USD"}}}
        fmt = detect_format(dyn)
        assert fmt.number_format == "us"
        assert fmt.date_format == "us"
        assert fmt.tax_term == "sales_tax"
        assert fmt.currency == "USD"

    def test_gst_currencies_map_to_gst_tax_term(self):
        dyn = {"canonical_extraction": {"details": {"currency": "AUD"}}}
        fmt = detect_format(dyn)
        assert fmt.tax_term == "gst"

    def test_missing_currency_returns_us_default(self):
        """Pass 1 may have missed currency; Pass 2 still needs a format guess."""
        fmt = detect_format({"canonical_extraction": {"details": {}}})
        assert fmt.number_format == "us"
        assert fmt.currency is None

    def test_malformed_dict_returns_safe_default(self):
        assert detect_format(None).currency is None
        assert detect_format({}).currency is None
        assert detect_format({"canonical_extraction": None}).currency is None


class TestFormatHints:
    def test_european_format_hints_mention_comma_decimal(self):
        hints = format_hints_for(DocumentFormat(number_format="european"))
        assert "European number formatting" in hints
        assert "1.234,56" in hints

    def test_vat_hint_names_european_tax_labels(self):
        hints = format_hints_for(DocumentFormat(tax_term="vat"))
        assert "VAT" in hints
        assert "TVA" in hints

    def test_none_format_returns_empty_string(self):
        assert format_hints_for(None) == ""

    def test_us_format_without_extras_returns_empty_string(self):
        """A US-format DocumentFormat with no VAT/GST nuance has nothing
        interesting to tell the LLM — empty hint block."""
        assert format_hints_for(DocumentFormat()) == ""


# ---------------------------------------------------------------------------
# Prompt factory honours use_cot + detected_format
# ---------------------------------------------------------------------------


class TestExtraFieldsMerge:
    """confidence_weighted_merge must union extra_fields across passes rather
    than picking one side wholesale — otherwise unbound labels found only in
    one pass get silently dropped from the audit trail."""

    def test_extra_fields_are_unioned_across_passes(self):
        r1 = {"canonical_extraction": {"details": {
            "extra_fields": {"P.O. #": "PO-1"},
        }}}
        r2 = {"canonical_extraction": {"details": {
            "extra_fields": {"Driver Name": "John"},
        }}}
        merged = confidence_weighted_merge(
            r1, QualityScore(score=85), r2, QualityScore(score=100),
        )
        extras = merged["canonical_extraction"]["details"]["extra_fields"]
        assert extras == {"P.O. #": "PO-1", "Driver Name": "John"}

    def test_extra_fields_collision_prefers_higher_confidence(self):
        r1 = {"canonical_extraction": {"details": {
            "extra_fields": {"P.O. #": "PO-OLD"},
        }}}
        r2 = {"canonical_extraction": {"details": {
            "extra_fields": {"P.O. #": "PO-NEW"},
        }}}
        merged = confidence_weighted_merge(
            r1, QualityScore(score=85), r2, QualityScore(score=100),
        )
        assert merged["canonical_extraction"]["details"]["extra_fields"] == {
            "P.O. #": "PO-NEW",
        }


class TestPromptCotAndFormatHints:
    def test_default_prompt_has_no_cot(self):
        specs = [_spec("total_amount", "summary", "currency_amount")]
        prompt = create_invoice_prompt(field_specs=specs)
        assert "Before extracting, reason through these steps" not in prompt

    def test_use_cot_appends_chain_of_thought(self):
        prompt = create_invoice_prompt(
            field_specs=[_spec("total_amount", "summary", "currency_amount")],
            use_cot=True,
        )
        assert "Before extracting, reason through these steps" in prompt

    def test_european_format_hint_is_inlined(self):
        prompt = create_invoice_prompt(
            field_specs=[_spec("total_amount", "summary", "currency_amount")],
            use_cot=True,
            detected_format=DocumentFormat(
                number_format="european", date_format="european", tax_term="vat"
            ),
        )
        assert "European number formatting" in prompt
        assert "VAT" in prompt


# ---------------------------------------------------------------------------
# Engine Pass 2 retry branch
# ---------------------------------------------------------------------------


def _make_instance(
    dynamic_model,
    *,
    invoice_number=None,
    total_amount=None,
    subtotal=None,
    tax=None,
    currency=None,
    raw_details=None,
):
    canonical_details: dict = {}
    if invoice_number is not None:
        canonical_details["invoice_number"] = invoice_number
    if total_amount is not None:
        canonical_details["total_amount"] = total_amount
    if subtotal is not None:
        canonical_details["subtotal_amount"] = subtotal
    if tax is not None:
        canonical_details["tax_amount"] = tax
    if currency is not None:
        canonical_details["currency"] = currency
    return dynamic_model(
        raw_extraction={"details": raw_details or []},
        canonical_extraction={
            "details": canonical_details,
            "document_type": "invoice",
            "is_invoice_confidence": 0.9,
        },
        line_items=[],
    )


class TestEnginePass2:
    @pytest.mark.asyncio
    async def test_pass1_good_enough_no_pass2(self, monkeypatch):
        """Pass 1 above threshold → single call, passes_used=1."""
        specs = [
            _spec("invoice_number", "header", "text"),
            _spec("total_amount", "summary", "currency_amount"),
        ]
        dynamic_model = build_canonical_extraction_model(specs)

        pass1 = _make_instance(
            dynamic_model,
            invoice_number="INV-1",
            total_amount=110.0,
            subtotal=100.0,
            tax=10.0,
        )

        engine = ExtractionEngine(
            model=MagicMock(),
            pass2_model=MagicMock(),
            quality_threshold=70,
        )
        mock_call = AsyncMock(return_value=pass1)
        monkeypatch.setattr(engine, "_call_gemini_dynamic", mock_call)

        result = await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
            org_context=OrgContext(),
        )

        assert mock_call.await_count == 1
        assert result.quality.score == 100
        assert result.quality.passes_used == 1

    @pytest.mark.asyncio
    async def test_pass1_low_quality_triggers_pass2_and_merges(self, monkeypatch):
        """Pass 1 below threshold → Pass 2 CoT retry fires, merged result wins.

        Pass 1 fixture carries both a negative amount (-5) AND math
        inconsistency (-10) to drop the score to 85 — giving a confidence
        delta >0.1 vs Pass 2's 100, so `confidence_weighted_merge` picks
        Pass 2's values per-field (not the amount-heuristic tie-break).
        """
        specs = [
            _spec("invoice_number", "header", "text"),
            _spec("total_amount", "summary", "currency_amount"),
            _spec("subtotal_amount", "summary", "currency_amount"),
            _spec("tax_amount", "summary", "currency_amount"),
        ]
        dynamic_model = build_canonical_extraction_model(specs)

        # Pass 1: negative subtotal + math-inconsistent. score=85.
        pass1 = _make_instance(
            dynamic_model,
            invoice_number="INV-1",
            total_amount=200.0,
            subtotal=-100.0,
            tax=10.0,
            currency="USD",
        )
        # Pass 2: clean. score=100.
        pass2 = _make_instance(
            dynamic_model,
            invoice_number="INV-1",
            total_amount=110.0,
            subtotal=100.0,
            tax=10.0,
            currency="USD",
        )

        engine = ExtractionEngine(
            model=MagicMock(),
            pass2_model=MagicMock(),
            quality_threshold=95,  # force pass2: pass1 will score 85
        )
        mock_call = AsyncMock(side_effect=[pass1, pass2])
        monkeypatch.setattr(engine, "_call_gemini_dynamic", mock_call)

        result = await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
            org_context=OrgContext(),
        )

        assert mock_call.await_count == 2
        # Pass 2 wins per-field on wider confidence delta.
        details = result.dynamic_result["canonical_extraction"]["details"]
        assert details["total_amount"] == 110.0
        assert details["subtotal_amount"] == 100.0
        assert result.quality.passes_used == 2
        assert result.quality.score == 100

    @pytest.mark.asyncio
    async def test_pass2_uses_secondary_model(self, monkeypatch):
        """Pass 2 call goes through the `pass2_model` override, not the primary."""
        specs = [
            _spec("invoice_number", "header", "text"),
            _spec("total_amount", "summary", "currency_amount"),
        ]
        dynamic_model = build_canonical_extraction_model(specs)

        pass1 = _make_instance(
            dynamic_model,
            total_amount=200.0,
            subtotal=100.0,
            tax=10.0,
        )
        pass2 = _make_instance(
            dynamic_model,
            invoice_number="INV-1",
            total_amount=110.0,
            subtotal=100.0,
            tax=10.0,
        )

        primary_model = MagicMock(name="primary")
        secondary_model = MagicMock(name="secondary")
        engine = ExtractionEngine(
            model=primary_model,
            pass2_model=secondary_model,
            quality_threshold=95,
        )

        # Capture which model each call used.
        called_models: list = []

        async def fake_call(prompt_template, text, schema, model=None):
            called_models.append(model or primary_model)
            return pass1 if len(called_models) == 1 else pass2

        monkeypatch.setattr(engine, "_call_gemini_dynamic", fake_call)

        await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
            org_context=OrgContext(),
        )

        assert len(called_models) == 2
        # Pass 1 → primary (default None passed through to active_model).
        assert called_models[0] is primary_model
        # Pass 2 → explicitly routed to secondary.
        assert called_models[1] is secondary_model

    @pytest.mark.asyncio
    async def test_pass2_failure_keeps_pass1(self, monkeypatch):
        """Pass 2 retry returns None (timeout) → Pass 1 result preserved."""
        specs = [
            _spec("total_amount", "summary", "currency_amount"),
            _spec("subtotal_amount", "summary", "currency_amount"),
            _spec("tax_amount", "summary", "currency_amount"),
        ]
        dynamic_model = build_canonical_extraction_model(specs)

        pass1 = _make_instance(
            dynamic_model, total_amount=200.0, subtotal=100.0, tax=10.0,
        )

        engine = ExtractionEngine(
            model=MagicMock(),
            pass2_model=MagicMock(),
            quality_threshold=95,
        )
        mock_call = AsyncMock(side_effect=[pass1, None])
        monkeypatch.setattr(engine, "_call_gemini_dynamic", mock_call)

        result = await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
            org_context=OrgContext(),
        )

        assert mock_call.await_count == 2
        # Pass 1 preserved; passes_used stays at 1.
        details = result.dynamic_result["canonical_extraction"]["details"]
        assert details["total_amount"] == 200.0
        assert result.quality.passes_used == 1

    @pytest.mark.asyncio
    async def test_pass2_skipped_when_no_text(self, monkeypatch):
        """Multimodal path w/ empty parse text → CoT retry would have no
        payload to reason over. Skip Pass 2 and keep the Pass 1 result."""
        specs = [
            _spec("total_amount", "summary", "currency_amount"),
            _spec("subtotal_amount", "summary", "currency_amount"),
            _spec("tax_amount", "summary", "currency_amount"),
        ]
        dynamic_model = build_canonical_extraction_model(specs)
        pass1 = _make_instance(
            dynamic_model, total_amount=200.0, subtotal=100.0, tax=10.0,
        )

        engine = ExtractionEngine(
            model=MagicMock(),
            pass2_model=MagicMock(),
            quality_threshold=95,
        )
        text_call = AsyncMock(return_value=pass1)
        multimodal_call = AsyncMock(return_value=pass1)
        monkeypatch.setattr(engine, "_call_gemini_dynamic", text_call)
        monkeypatch.setattr(engine, "_call_gemini_multimodal", multimodal_call)

        # Image-only PDF: is_text_based=False, empty raw_text.
        pr = ParseResult(
            raw_text="", elements=[], tables=[], page_count=1, is_text_based=False,
        )
        result = await engine.extract(
            parse_result=pr,
            field_specs=specs,
            pdf_bytes=b"%PDF-stub",
        )

        # Multimodal fires once; text-path Pass 2 is skipped because text == "".
        assert multimodal_call.await_count == 1
        assert text_call.await_count == 0
        assert result.quality.passes_used == 1
