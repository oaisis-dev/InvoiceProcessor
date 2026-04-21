"""Phase 7 — Pass 3 field-specific parallel re-extraction.

Covers:
- Target selection: missing critical fields + invalid_fields union, dedup'd.
- Parallel dispatch: one _call_gemini_dynamic per target, concurrently.
- Patch semantics: present-and-valid fields aren't re-asked; missing/invalid
  fields get the retry value when it's non-None.
- Skipping: no failing fields → no Pass 3; empty text → no Pass 3.
- Unknown field_keys in invalid_fields are filtered (no prompt available).
- Pass 3 uses the secondary (pass2) model, not the primary.
"""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest
from src.extraction.engine import ExtractionEngine, _pass3_targets
from src.extraction.models import (
    CanonicalFieldSpec,
    OrgContext,
    QualityScore,
    build_canonical_extraction_model,
)
from src.parsing.models import ParseResult
from src.prompts.field_specific import SingleFloat, SingleString


def _spec(field_key: str, section_type: str, data_type: str) -> CanonicalFieldSpec:
    return CanonicalFieldSpec(
        field_key=field_key,
        display_name=field_key.replace("_", " ").title(),
        section_type=section_type,  # type: ignore[arg-type]
        data_type=data_type,  # type: ignore[arg-type]
        aliases=[],
    )


def _parse_result(text: str = "Acme Corp Invoice Total $110") -> ParseResult:
    return ParseResult(raw_text=text, elements=[], tables=[], page_count=1)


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
    ]:
        if value is not None:
            details[key] = value
    return dynamic_model(
        raw_extraction={"details": {}},
        canonical_extraction={
            "details": details,
            "document_type": "invoice",
            "is_invoice_confidence": 0.9,
        },
        line_items=[],
    )


# ---------------------------------------------------------------------------
# _pass3_targets — decision logic
# ---------------------------------------------------------------------------


_ALL_CRITICAL_SPECS = [
    _spec("invoice_number", "header", "text"),
    _spec("invoice_date", "header", "date"),
    _spec("vendor_name", "header", "text"),
    _spec("currency", "header", "text"),
    _spec("total_amount", "summary", "currency_amount"),
]


class TestPass3Targets:
    def test_missing_critical_fields_become_targets(self):
        dyn = {"canonical_extraction": {"details": {
            "invoice_number": "INV-1",
            # vendor_name, total_amount, currency, invoice_date all missing
        }}}
        targets = _pass3_targets(dyn, QualityScore(score=70), _ALL_CRITICAL_SPECS)
        # All four critical-but-missing fields appear; invoice_number does not.
        assert set(targets) == {
            "vendor_name", "total_amount", "currency", "invoice_date",
        }
        assert "invoice_number" not in targets

    def test_all_criticals_present_returns_empty(self):
        dyn = {"canonical_extraction": {"details": {
            "invoice_number": "INV-1",
            "invoice_date": "2024-01-01",
            "vendor_name": "Acme",
            "currency": "USD",
            "total_amount": 110.0,
        }}}
        assert _pass3_targets(dyn, QualityScore(score=100), _ALL_CRITICAL_SPECS) == []

    def test_invalid_fields_added_to_targets(self):
        dyn = {"canonical_extraction": {"details": {
            "invoice_number": "INV-1",
            "invoice_date": "2024-01-01",
            "vendor_name": "Acme",
            "currency": "USD",
            "total_amount": -110.0,  # present but negative
        }}}
        targets = _pass3_targets(
            dyn,
            QualityScore(score=95, invalid_fields=["total_amount"]),
            _ALL_CRITICAL_SPECS,
        )
        assert targets == ["total_amount"]

    def test_invalid_and_missing_union_and_dedup(self):
        """If a field is in invalid_fields AND also happens to match a missing
        critical key, it appears once, not twice."""
        dyn = {"canonical_extraction": {"details": {
            # total_amount missing
        }}}
        targets = _pass3_targets(
            dyn,
            QualityScore(score=70, invalid_fields=["total_amount"]),
            _ALL_CRITICAL_SPECS,
        )
        assert targets.count("total_amount") == 1

    def test_invalid_field_without_prompt_is_filtered(self):
        """A custom org field with no FIELD_PROMPTS entry can't be re-extracted;
        skip it instead of crashing."""
        dyn = {"canonical_extraction": {"details": {
            "invoice_number": "INV-1",
            "invoice_date": "2024-01-01",
            "vendor_name": "Acme",
            "currency": "USD",
            "total_amount": 110.0,
        }}}
        targets = _pass3_targets(
            dyn,
            QualityScore(score=95, invalid_fields=["driver_name"]),
            _ALL_CRITICAL_SPECS,
        )
        assert targets == []

    def test_empty_details_handled(self):
        targets = _pass3_targets({}, QualityScore(score=0), _ALL_CRITICAL_SPECS)
        # All 5 critical fields missing.
        assert set(targets) == {
            "total_amount", "currency", "vendor_name",
            "invoice_date", "invoice_number",
        }

    def test_missing_field_not_in_specs_is_skipped(self):
        """Critical key not in field_specs → no retry (org doesn't track it)."""
        dyn = {"canonical_extraction": {"details": {
            "invoice_number": "INV-1",
            # vendor_name, currency, invoice_date, total_amount all missing
        }}}
        narrow_specs = [_spec("invoice_number", "header", "text")]
        # Only invoice_number in specs → vendor_name etc aren't retry-eligible.
        targets = _pass3_targets(dyn, QualityScore(score=95), narrow_specs)
        assert targets == []


# ---------------------------------------------------------------------------
# Engine Pass 3 integration
# ---------------------------------------------------------------------------


class TestEnginePass3:
    @pytest.mark.asyncio
    async def test_pass3_fires_for_missing_vendor_name(self, monkeypatch):
        """Pass 1 returned a clean but vendor-less invoice → Pass 3 retries
        just vendor_name and patches the value back in."""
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
            currency="USD",
            total_amount=110.0,
            subtotal=100.0,
            tax=10.0,
            # vendor_name deliberately missing
        )

        # Track which calls went where.
        calls: list[tuple] = []

        async def fake_call(prompt_template, text, schema, model=None):
            calls.append((prompt_template[:40], schema.__name__, model))
            if schema.__name__ == "DynamicPerInvoiceExtraction":
                return pass1
            if schema is SingleString:
                return SingleString(value="Acme Corp")
            return SingleString(value=None)

        engine = ExtractionEngine(
            model=MagicMock(),
            pass2_model=MagicMock(),
            quality_threshold=0,  # never fire Pass 2 — isolate Pass 3
        )
        monkeypatch.setattr(engine, "_call_gemini_dynamic", fake_call)

        result = await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
            org_context=OrgContext(),
        )

        # Exactly 2 calls: Pass 1 (full schema) + Pass 3 single-field.
        assert len(calls) == 2
        pass1_call, pass3_call = calls
        assert pass1_call[1] == "DynamicPerInvoiceExtraction"
        assert pass3_call[1] == "SingleString"
        details = result.dynamic_result["canonical_extraction"]["details"]
        assert details["vendor_name"] == "Acme Corp"
        assert result.quality.passes_used == 2  # Pass 1 then Pass 3 (no Pass 2)

    @pytest.mark.asyncio
    async def test_pass3_parallel_for_multiple_missing(self, monkeypatch):
        """Multiple missing fields → all retry calls fire (asyncio.gather)."""
        specs = [
            _spec("invoice_number", "header", "text"),
            _spec("invoice_date", "header", "date"),
            _spec("vendor_name", "header", "text"),
            _spec("currency", "header", "text"),
            _spec("total_amount", "summary", "currency_amount"),
        ]
        dynamic_model = build_canonical_extraction_model(specs)

        # Pass 1: only invoice_number present; vendor, date, currency, total missing.
        pass1 = _make_instance(dynamic_model, invoice_number="INV-1")

        # Match each single-field prompt by the unique phrasing in its
        # template. Substring-search is intentional (doesn't depend on the
        # caller injecting the field name).
        async def fake_call(prompt_template, text, schema, model=None):
            if schema.__name__ == "DynamicPerInvoiceExtraction":
                return pass1
            if "total amount due" in prompt_template:
                return SingleFloat(value=110.0)
            if "vendor/supplier name" in prompt_template:
                return SingleString(value="Acme")
            if "invoice issue date" in prompt_template:
                return SingleString(value="2024-06-15")
            if "currency used" in prompt_template:
                return SingleString(value="USD")
            return schema(value=None)  # type: ignore[call-arg]

        engine = ExtractionEngine(
            model=MagicMock(),
            pass2_model=MagicMock(),
            quality_threshold=0,  # no Pass 2
        )
        monkeypatch.setattr(engine, "_call_gemini_dynamic", fake_call)

        result = await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
            org_context=OrgContext(),
        )

        details = result.dynamic_result["canonical_extraction"]["details"]
        assert details["vendor_name"] == "Acme"
        assert details["invoice_date"] == "2024-06-15"
        assert details["currency"] == "USD"
        assert details["total_amount"] == 110.0

    @pytest.mark.asyncio
    async def test_pass3_uses_secondary_model(self, monkeypatch):
        specs = [
            _spec("invoice_number", "header", "text"),
            _spec("invoice_date", "header", "date"),
            _spec("vendor_name", "header", "text"),
            _spec("currency", "header", "text"),
            _spec("total_amount", "summary", "currency_amount"),
        ]
        dynamic_model = build_canonical_extraction_model(specs)
        pass1 = _make_instance(
            dynamic_model,
            invoice_number="INV-1",
            invoice_date="2024-01-01",
            currency="USD",
            total_amount=110.0,
            # vendor_name missing → Pass 3 target
        )
        primary = MagicMock(name="primary")
        secondary = MagicMock(name="secondary")

        call_models: list = []

        async def fake_call(prompt_template, text, schema, model=None):
            call_models.append(model or primary)
            if schema.__name__ == "DynamicPerInvoiceExtraction":
                return pass1
            return SingleString(value="Acme")

        engine = ExtractionEngine(
            model=primary,
            pass2_model=secondary,
            quality_threshold=0,  # skip Pass 2
        )
        monkeypatch.setattr(engine, "_call_gemini_dynamic", fake_call)

        await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
            org_context=OrgContext(),
        )

        # Pass 1 → primary; Pass 3 → secondary.
        assert call_models[0] is primary
        assert call_models[1] is secondary

    @pytest.mark.asyncio
    async def test_pass3_skipped_when_nothing_missing(self, monkeypatch):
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
            total_amount=110.0,
            subtotal=100.0,
            tax=10.0,
        )
        engine = ExtractionEngine(
            model=MagicMock(),
            pass2_model=MagicMock(),
            quality_threshold=0,
        )
        mock_call = AsyncMock(return_value=pass1)
        monkeypatch.setattr(engine, "_call_gemini_dynamic", mock_call)

        result = await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
            org_context=OrgContext(),
        )

        assert mock_call.await_count == 1  # Pass 1 only
        assert result.quality.passes_used == 1

    @pytest.mark.asyncio
    async def test_pass3_retry_returns_none_keeps_missing(self, monkeypatch):
        """Pass 3 single-field call returns None → field stays missing,
        passes_used does not increment (no patch applied)."""
        specs = [
            _spec("invoice_number", "header", "text"),
            _spec("invoice_date", "header", "date"),
            _spec("vendor_name", "header", "text"),
            _spec("currency", "header", "text"),
            _spec("total_amount", "summary", "currency_amount"),
        ]
        dynamic_model = build_canonical_extraction_model(specs)
        pass1 = _make_instance(
            dynamic_model,
            invoice_number="INV-1",
            invoice_date="2024-01-01",
            currency="USD",
            total_amount=110.0,
            # vendor_name missing
        )

        async def fake_call(prompt_template, text, schema, model=None):
            if schema.__name__ == "DynamicPerInvoiceExtraction":
                return pass1
            return None  # Pass 3 call fails

        engine = ExtractionEngine(
            model=MagicMock(),
            pass2_model=MagicMock(),
            quality_threshold=0,
        )
        monkeypatch.setattr(engine, "_call_gemini_dynamic", fake_call)

        result = await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
            org_context=OrgContext(),
        )

        details = result.dynamic_result["canonical_extraction"]["details"]
        assert details.get("vendor_name") is None
        # No patch applied → passes_used stays at 1.
        assert result.quality.passes_used == 1

    @pytest.mark.asyncio
    async def test_pass3_recovers_invalid_field(self, monkeypatch):
        """Negative total → invalid_fields → Pass 3 fires → positive value
        overwrites the broken one."""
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
            total_amount=-110.0,  # negative → invalid_fields
            subtotal=100.0,
            tax=10.0,
        )

        async def fake_call(prompt_template, text, schema, model=None):
            if schema.__name__ == "DynamicPerInvoiceExtraction":
                return pass1
            if schema is SingleFloat:
                return SingleFloat(value=110.0)
            return None

        engine = ExtractionEngine(
            model=MagicMock(),
            pass2_model=MagicMock(),
            quality_threshold=0,  # no Pass 2
        )
        monkeypatch.setattr(engine, "_call_gemini_dynamic", fake_call)

        result = await engine.extract(
            parse_result=_parse_result(),
            field_specs=specs,
            org_context=OrgContext(),
        )

        details = result.dynamic_result["canonical_extraction"]["details"]
        # Pass 3 overwrote the negative value.
        assert details["total_amount"] == 110.0

    @pytest.mark.asyncio
    async def test_pass3_skipped_when_no_text(self, monkeypatch):
        """Multimodal path with empty parse text → Pass 3 (text-only) skipped
        even if critical fields are missing."""
        specs = [
            _spec("invoice_number", "header", "text"),
            _spec("invoice_date", "header", "date"),
            _spec("vendor_name", "header", "text"),
            _spec("currency", "header", "text"),
            _spec("total_amount", "summary", "currency_amount"),
        ]
        dynamic_model = build_canonical_extraction_model(specs)
        # Sparse Pass 1 — lots of missing fields.
        pass1 = _make_instance(dynamic_model, invoice_number="INV-1")

        text_call = AsyncMock(return_value=pass1)
        multimodal_call = AsyncMock(return_value=pass1)
        engine = ExtractionEngine(
            model=MagicMock(),
            pass2_model=MagicMock(),
            quality_threshold=0,
        )
        monkeypatch.setattr(engine, "_call_gemini_dynamic", text_call)
        monkeypatch.setattr(engine, "_call_gemini_multimodal", multimodal_call)

        pr = ParseResult(
            raw_text="", elements=[], tables=[], page_count=1, is_text_based=False,
        )
        result = await engine.extract(
            parse_result=pr,
            field_specs=specs,
            pdf_bytes=b"%PDF-stub",
        )

        # Multimodal Pass 1 ran; Pass 3 text-only did not.
        assert multimodal_call.await_count == 1
        assert text_call.await_count == 0
        assert result.quality.passes_used == 1
