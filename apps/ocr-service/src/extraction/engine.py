"""Dynamic-schema extraction engine.

The engine receives a `canonical_fields` spec list from the worker on every
call (system ∪ org canonical fields + aggregated aliases) and builds a
Pydantic response_schema per request.

Pass flow (Pass 1 always runs; Passes 2-3 fire conditionally):
- Pass 1: dynamic-schema Gemini call. Multimodal when the PDF has no text
  layer; text-only otherwise.
- Pass 2: CoT retry on the secondary model with locale hints derived from
  Pass 1's currency. Fires when Pass 1 quality < threshold and we have
  text. Merged with Pass 1 via `confidence_weighted_merge`.
- Pass 3: per-field re-extraction. Looks for critical canonical fields
  still missing or invalid; runs one focused Gemini call per failing
  field in parallel and patches values back in.
- Pass 4: deterministic math-consistency fix runs after every pass that
  changes the dict, filling derivable missing amount fields.

`Unstructured` (fast/local) and `LlamaParse` (hi_res / ocr_only cloud) are
the only parsers — image-only PDFs flow through the multimodal path on
the engine side rather than triggering a third parser.
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from google import genai
from google.genai import types as genai_types
from pydantic import BaseModel

from src.core.request_context import RequestContext
from src.extraction.models import (
    CanonicalFieldSpec,
    ExtractionResult,
    OrgContext,
    QualityScore,
    build_canonical_extraction_model,
)
from src.extraction.quality import confidence_weighted_merge, score_quality
from src.parsing.models import ParseResult
from src.prompts.factory import create_invoice_prompt
from src.prompts.field_specific import (
    CRITICAL_FIELD_KEYS,
    FIELD_PROMPTS,
    FIELD_SCHEMAS,
)
from src.prompts.format_detection import detect_format

logger = logging.getLogger(__name__)


def _clean_schema_for_gemini(schema: dict) -> dict:
    """Remove fields that Gemini's API doesn't support (e.g. $defs, title).

    Also strips `additionalProperties` (emitted by Pydantic for `extra='allow'`
    classes and `dict[str, Any]` fields) — Gemini's response schema validator
    rejects it. Freeform dict fields become plain `{type: object}`.
    """
    defs = schema.pop("$defs", {})

    _DROP_KEYS = {"title", "default", "additionalProperties"}

    def _resolve(obj: dict) -> dict:
        if "$ref" in obj:
            ref_name = obj["$ref"].split("/")[-1]
            resolved = defs.get(ref_name, {})
            return _resolve(resolved)
        # anyOf with null — Gemini doesn't support anyOf, pick the non-null type.
        if "anyOf" in obj:
            for option in obj["anyOf"]:
                if option.get("type") != "null":
                    return _resolve(option) if isinstance(option, dict) else option
            return {"type": "string"}
        cleaned: dict = {}
        for key, value in obj.items():
            if key in _DROP_KEYS:
                continue
            if isinstance(value, dict):
                cleaned[key] = _resolve(value)
            elif isinstance(value, list):
                cleaned[key] = [_resolve(v) if isinstance(v, dict) else v for v in value]
            else:
                cleaned[key] = value
        return cleaned

    return _resolve(schema)


class ExtractionEngine:
    """Runs dynamic-schema extraction with conditional multi-pass retries."""

    def __init__(
        self,
        client: genai.Client,
        model_id: str,
        timeout_llm: float = 60.0,
        pass2_model_id: str | None = None,
        quality_threshold: int = 70,
        temperature: float = 0.1,
    ) -> None:
        self._client = client
        self._model_id = model_id
        self._timeout = timeout_llm
        # Secondary model for Pass 2 CoT retry. Falls back to the primary
        # model when None (CoT + format hints alone often unblock a weak
        # Pass 1).
        self._pass2_model_id = pass2_model_id or model_id
        self._quality_threshold = quality_threshold
        self._temperature = temperature

    async def extract(
        self,
        parse_result: ParseResult,
        field_specs: list[CanonicalFieldSpec],
        pdf_bytes: bytes | None = None,
        org_context: OrgContext | None = None,
    ) -> ExtractionResult:
        """Run Gemini with a dynamic Pydantic schema built from `field_specs`.

        Pass 1 always runs. Multimodal routing — when `pdf_bytes` is supplied
        AND `parse_result.is_text_based` is False, Pass 1 goes through the
        multimodal Gemini path (PDF read visually). Otherwise Pass 1 uses
        the text-only path.

        Pass 2 retry — when Pass 1 succeeded, its quality score is below
        `self._quality_threshold`, and `text` is non-empty, a second Gemini
        call runs with chain-of-thought instructions and locale hints
        derived from Pass 1's currency. Pass 2 uses `self._pass2_model`
        (Flash by default) and is merged with Pass 1 via
        `confidence_weighted_merge`. Skipped on multimodal-only runs (the
        PDF was already the ground truth).

        Pass 3 — per-field re-extraction for missing/invalid critical fields.
        Pass 4 — deterministic math fix runs after every pass that mutates
        the dict.

        On Gemini failure: `dynamic_result=None` + `quality.score=0` so
        worker telemetry flags the degraded run.
        """
        ctx = org_context or OrgContext()
        text = self._prepare_text(parse_result)

        dynamic_model = build_canonical_extraction_model(field_specs)
        prompt = create_invoice_prompt(
            company_name=ctx.company_name,
            field_specs=field_specs,
        )

        # Route to multimodal when:
        # 1. The parser couldn't read any text (scanned PDF without OCR), OR
        # 2. The parser read text but found zero tables — column-aligned
        #    invoices (e.g. monospaced text without markdown pipes) come back
        #    as `is_text_based=True` with `tables_found=0`. Sending only
        #    flat markdown to Gemini means it loses the row/column structure
        #    of the items table; multimodal lets Gemini read the PDF visually
        #    and recover both the line items and any totals printed inside
        #    the column block.
        no_tables_found = not parse_result.tables
        use_multimodal = pdf_bytes is not None and (
            not parse_result.is_text_based or no_tables_found
        )
        strategy_used = "multimodal" if use_multimodal else "text"
        RequestContext.bind(extraction_strategy=strategy_used)

        if use_multimodal:
            assert pdf_bytes is not None
            dynamic_instance = await self._call_gemini_multimodal(
                prompt, pdf_bytes, dynamic_model, enrichment_text=text or None,
            )
        else:
            dynamic_instance = await self._call_gemini_dynamic(
                prompt, text, dynamic_model,
            )

        if dynamic_instance is None:
            quality = QualityScore(
                score=0,
                passes_used=1,
                issues=["dynamic_extraction_failed"],
            )
            dynamic_result: dict[str, Any] | None = None
        else:
            dynamic_result = dynamic_instance.model_dump()
            _apply_math_consistency_fix(dynamic_result)
            _null_fabricated_due_date(dynamic_result)
            quality = score_quality(
                dynamic_result, passes_used=1, field_specs=field_specs
            )

        logger.info(
            "Dynamic extraction Pass 1: %d fields, success=%s, quality=%d, issues=%s",
            len(field_specs),
            dynamic_instance is not None,
            quality.score,
            quality.issues,
        )

        # Pass 2 — fires when Pass 1 succeeded but quality is below threshold.
        if (
            dynamic_result is not None
            and quality.score < self._quality_threshold
            and text  # CoT retry needs a text payload
        ):
            retry_result = await self._run_pass2(
                dynamic_result, field_specs, ctx, text, dynamic_model, quality
            )
            if retry_result is not None:
                dynamic_result = retry_result
                # Per-key merge can pick values from different passes
                # (e.g. Pass 1's subtotal + Pass 2's total) creating a
                # fresh inconsistency. Re-apply the math fix before scoring.
                _apply_math_consistency_fix(dynamic_result)
                _null_fabricated_due_date(dynamic_result)
                quality = score_quality(
                    dynamic_result, passes_used=2, field_specs=field_specs
                )
                logger.info(
                    "Dynamic extraction Pass 2 merged: quality=%d, issues=%s",
                    quality.score,
                    quality.issues,
                )

        # Pass 3 — per-field re-extraction for critical fields still missing/invalid.
        if dynamic_result is not None and text:
            failing_fields = _pass3_targets(dynamic_result, quality, field_specs)
            if failing_fields:
                passes_so_far = quality.passes_used
                patched = await self._run_pass3(
                    dynamic_result, failing_fields, text
                )
                if patched is not None:
                    dynamic_result = patched
                    _apply_math_consistency_fix(dynamic_result)
                    _null_fabricated_due_date(dynamic_result)
                    quality = score_quality(
                        dynamic_result,
                        passes_used=passes_so_far + 1,
                        field_specs=field_specs,
                    )
                    logger.info(
                        "Dynamic extraction Pass 3 patched: fields=%s, "
                        "quality=%d, issues=%s",
                        failing_fields,
                        quality.score,
                        quality.issues,
                    )

        return ExtractionResult(quality=quality, dynamic_result=dynamic_result)

    async def _run_pass2(
        self,
        pass1_result: dict[str, Any],
        field_specs: list[CanonicalFieldSpec],
        ctx: OrgContext,
        text: str,
        dynamic_model: type[BaseModel],
        pass1_quality: QualityScore,
    ) -> dict[str, Any] | None:
        """Run the Pass 2 CoT retry and merge with Pass 1 by confidence."""
        detected = detect_format(pass1_result)
        RequestContext.bind(
            pass2_triggered=True,
            detected_currency=detected.currency,
            detected_number_format=detected.number_format,
            detected_tax_term=detected.tax_term,
        )

        cot_prompt = create_invoice_prompt(
            company_name=ctx.company_name,
            field_specs=field_specs,
            use_cot=True,
            detected_format=detected,
        )
        instance = await self._call_gemini_dynamic(
            cot_prompt, text, dynamic_model, model_id=self._pass2_model_id,
        )
        if instance is None:
            logger.info("Dynamic extraction Pass 2: retry returned None; keeping Pass 1")
            return None

        pass2_dict = instance.model_dump()
        _apply_math_consistency_fix(pass2_dict)
        _null_fabricated_due_date(pass2_dict)
        pass2_quality = score_quality(
            pass2_dict, passes_used=2, field_specs=field_specs
        )
        logger.info(
            "Dynamic extraction Pass 2 raw: quality=%d, issues=%s",
            pass2_quality.score,
            pass2_quality.issues,
        )

        return confidence_weighted_merge(
            pass1_result, pass1_quality, pass2_dict, pass2_quality
        )

    async def _run_pass3(
        self,
        current_result: dict[str, Any],
        failing_fields: list[str],
        text: str,
    ) -> dict[str, Any] | None:
        """Fire one focused Gemini call per failing field in parallel."""
        RequestContext.bind(
            pass3_triggered=True,
            pass3_fields=list(failing_fields),
        )

        tasks = [
            self._extract_single_field(field_name, text)
            for field_name in failing_fields
        ]
        results = await asyncio.gather(*tasks)

        details = _details_mut(current_result)
        patched_any = False
        for field_name, value in results:
            if value is None or value == "":
                continue
            details[field_name] = value
            patched_any = True
            logger.info(
                "Pass 3: patched %s = %r via single-field retry",
                field_name,
                value,
            )

        return current_result if patched_any else None

    async def _extract_single_field(
        self,
        field_name: str,
        text: str,
    ) -> tuple[str, Any]:
        """Run one narrow Gemini call asking for a single field's value."""
        prompt_template = FIELD_PROMPTS.get(field_name)
        schema = FIELD_SCHEMAS.get(field_name)
        if not prompt_template or not schema:
            return (field_name, None)

        instance = await self._call_gemini_dynamic(
            prompt_template, text, schema, model_id=self._pass2_model_id
        )
        if instance is None:
            return (field_name, None)
        return (field_name, getattr(instance, "value", None))

    def _prepare_text(self, parse_result: ParseResult) -> str:
        """Combine raw text with table HTML for richer LLM context."""
        parts = [parse_result.raw_text]
        for table in parse_result.tables:
            parts.append(f"\n[TABLE on page {table.page}]\n{table.html}")
        return "\n".join(parts)

    async def _call_gemini_dynamic(
        self,
        prompt_template: str,
        text: str,
        schema: type[BaseModel],
        model_id: str | None = None,
    ) -> BaseModel | None:
        """Call Gemini with a dynamic Pydantic schema as response_schema.
        Returns None on timeout/failure (caller surfaces degraded quality).
        """
        # str.replace, not .format(): the prompt template contains literal
        # JSON examples like {"Invoice No.": "INV-001"} that .format would
        # parse as placeholders and crash on. The only real placeholder we
        # need to fill is {text}, so a targeted replace is safer.
        prompt = prompt_template.replace("{text}", text)
        active_model_id = model_id or self._model_id
        try:
            response = await asyncio.wait_for(
                self._client.aio.models.generate_content(
                    model=active_model_id,
                    contents=prompt,
                    config=genai_types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=_clean_schema_for_gemini(
                            schema.model_json_schema()
                        ),
                        # 32K accommodates complex PDFs (5+ pages, many
                        # line items). 8K was hitting mid-JSON truncation
                        # on multi-page tables, surfacing as "Expecting
                        # property name" parse errors.
                        max_output_tokens=32768,
                        temperature=self._temperature,
                    ),
                ),
                timeout=self._timeout,
            )
            raw = response.text
            logger.debug(
                "Dynamic Gemini raw response (%d chars): %s",
                len(raw) if raw else 0,
                (raw or "")[:500],
            )
            if not raw:
                logger.error("Dynamic Gemini returned an empty response body")
                return None
            data = json.loads(raw)
            return schema.model_validate(data)
        except TimeoutError:
            logger.warning(
                "Dynamic Gemini call timed out after %.0fs", self._timeout
            )
            RequestContext.bind(error={
                "type": "TimeoutError",
                "message": f"Gemini call timed out after {self._timeout:.0f}s",
                "code": "LLM_TIMEOUT",
            })
            return None
        except Exception as exc:
            logger.error("Dynamic Gemini extraction failed: %s", exc)
            RequestContext.bind(error={
                "type": type(exc).__name__,
                "message": str(exc)[:200],
                "code": "LLM_EXTRACTION_FAILED",
            })
            return None

    async def _call_gemini_multimodal(
        self,
        prompt_template: str,
        pdf_bytes: bytes,
        schema: type[BaseModel],
        enrichment_text: str | None = None,
    ) -> BaseModel | None:
        """Call Gemini with the PDF as a multimodal input — the model reads
        the document natively, handling scans and image-only text layers
        that the text path can't extract.

        `enrichment_text` (optional) — when the PDF had at least some text
        layer, pass it alongside the PDF so Gemini benefits from both views.
        For pure image scans it's None and Gemini works from pixels alone.
        """
        if enrichment_text:
            prompt = prompt_template.replace(
                "{text}",
                (
                    "The attached PDF is the primary source. Additional text "
                    "extracted by a local parser is included below for "
                    "reference, but trust the PDF when they disagree:\n\n"
                    f"{enrichment_text}"
                ),
            )
        else:
            prompt = prompt_template.replace(
                "{text}",
                (
                    "The attached PDF is the only source — no text extraction "
                    "was possible upstream (image-only / scanned document). "
                    "Read the PDF directly and extract all fields from its "
                    "visual content."
                ),
            )

        pdf_part = genai_types.Part.from_bytes(
            data=pdf_bytes,
            mime_type="application/pdf",
        )
        # The SDK types `contents` as a long union that includes
        # `list[str | Image | File | Part]`. List invariance makes any
        # narrower literal (e.g. `list[str | Part]`) fail mypy even though
        # the runtime accepts it. Ignoring the arg-type is safer than
        # fabricating a dummy Image / File to satisfy the stubs.
        multimodal_contents: list[str | genai_types.Part] = [prompt, pdf_part]

        try:
            response = await asyncio.wait_for(
                self._client.aio.models.generate_content(
                    model=self._model_id,
                    contents=multimodal_contents,  # type: ignore[arg-type]
                    config=genai_types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=_clean_schema_for_gemini(
                            schema.model_json_schema()
                        ),
                        max_output_tokens=32768,
                        temperature=self._temperature,
                    ),
                ),
                timeout=self._timeout,
            )
            raw = response.text
            logger.debug(
                "Multimodal Gemini raw response (%d chars): %s",
                len(raw) if raw else 0,
                (raw or "")[:500],
            )
            if not raw:
                logger.error("Multimodal Gemini returned an empty response body")
                return None
            data = json.loads(raw)
            return schema.model_validate(data)
        except TimeoutError:
            logger.warning(
                "Multimodal Gemini call timed out after %.0fs", self._timeout
            )
            RequestContext.bind(error={
                "type": "TimeoutError",
                "message": f"Multimodal Gemini timed out after {self._timeout:.0f}s",
                "code": "LLM_MULTIMODAL_TIMEOUT",
            })
            return None
        except Exception as exc:
            logger.error("Multimodal Gemini extraction failed: %s", exc)
            RequestContext.bind(error={
                "type": type(exc).__name__,
                "message": str(exc)[:200],
                "code": "LLM_MULTIMODAL_FAILED",
            })
            return None


# ---------------------------------------------------------------------------
# Post-extraction safety nets
# ---------------------------------------------------------------------------


def _as_number(value: Any) -> float | None:
    """Return `value` as float iff it's a real numeric (excludes bool and strings)."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    return None


def _apply_math_consistency_fix(dyn: dict[str, Any]) -> None:
    """Deterministic Pass-4 recovery over the canonical amount fields.

    Only fills missing fields — never overwrites an LLM-emitted value.
    Cheap, no extra LLM calls.

    Derivations (first match wins for each output field):
      1. tax_amount      = round(subtotal * tax_rate / 100, 2)
      2. total_amount    = round(subtotal + tax, 2)
      3. subtotal_amount = round(total - tax, 2)
      4. tax_amount      = round(total - subtotal, 2)
      5. tax_rate        = round(100 * tax / subtotal, 2)
         (guard: only when 0 < rate <= 100)

    Additionally: if line_items carry extended_price, log a warning when the
    sum diverges from subtotal by more than $0.50 — observational only.
    """
    details = (
        dyn.get("canonical", {}).get("details")
        if isinstance(dyn, dict)
        else None
    )
    if not isinstance(details, dict):
        return

    subtotal = _as_number(details.get("subtotal_amount"))
    tax = _as_number(details.get("tax_amount"))
    total = _as_number(details.get("total_amount"))
    tax_rate = _as_number(details.get("tax_rate"))

    if tax is None and tax_rate is not None and subtotal is not None and subtotal > 0:
        tax = round(subtotal * (tax_rate / 100.0), 2)
        details["tax_amount"] = tax
        logger.info(
            "Math fix: derived tax_amount=%.2f from rate=%.2f%% * subtotal=%.2f",
            tax, tax_rate, subtotal,
        )

    if total is None and subtotal is not None and tax is not None:
        total = round(subtotal + tax, 2)
        details["total_amount"] = total
        logger.info("Math fix: derived total_amount=%.2f from subtotal+tax", total)

    if subtotal is None and total is not None and tax is not None:
        subtotal = round(total - tax, 2)
        details["subtotal_amount"] = subtotal
        logger.info("Math fix: derived subtotal_amount=%.2f from total-tax", subtotal)

    if tax is None and total is not None and subtotal is not None:
        tax = round(total - subtotal, 2)
        details["tax_amount"] = tax
        logger.info("Math fix: derived tax_amount=%.2f from total-subtotal", tax)

    if (
        tax_rate is None
        and tax is not None
        and subtotal is not None
        and subtotal > 0
    ):
        candidate = round((tax / subtotal) * 100.0, 2)
        if 0 < candidate <= 100:
            details["tax_rate"] = candidate
            logger.info("Math fix: derived tax_rate=%.2f%%", candidate)

    _warn_line_items_vs_subtotal(dyn, subtotal)


def _warn_line_items_vs_subtotal(
    dyn: dict[str, Any], subtotal: float | None
) -> None:
    """Log a warning when line_items.extended_price sum diverges from subtotal."""
    if subtotal is None or subtotal <= 0:
        return
    canonical = dyn.get("canonical") if isinstance(dyn, dict) else None
    line_items = (
        canonical.get("line_items") if isinstance(canonical, dict) else None
    )
    if not isinstance(line_items, list) or not line_items:
        return

    items_sum = 0.0
    found_any = False
    for li in line_items:
        if not isinstance(li, dict):
            continue
        ext = _as_number(li.get("extended_price"))
        if ext is None:
            continue
        items_sum += ext
        found_any = True

    if not found_any:
        return

    delta = abs(items_sum - subtotal)
    if delta > 0.50:
        logger.warning(
            "Math fix: line_items extended_price sum (%.2f) diverges from "
            "subtotal_amount (%.2f) by %.2f — possible missing row",
            items_sum, subtotal, delta,
        )


# Label fragments that identify a raw-block entry as a due-date label.
# Matched case-insensitively against each raw.details label. If none of
# these appear in raw, any canonical due_date is treated as fabricated
# (Gemini inferred it from a line-item date range, a service period, or
# a payment-term phrase rather than extracting from a printed label).
_DUE_DATE_LABEL_FRAGMENTS = (
    "due date",
    "payment due",
    "date due",
    "due by",
    "pay by",
    "échéance",
)


def _null_fabricated_due_date(dyn: dict[str, Any]) -> None:
    """Null canonical due_date when no due-date label exists in raw.details.

    Backstop for a Gemini bias that ignores the prompt's explicit "don't
    fabricate due_date" rule — the model keeps inferring due_date from
    trial periods, subscription windows, and line-item date ranges even
    when the header has no due-date label. Since raw.details is supposed
    to capture every label populated in canonical, the absence of a
    due-date label there is an unambiguous signal the canonical value
    came from inference rather than extraction.
    """
    canonical = dyn.get("canonical") if isinstance(dyn, dict) else None
    if not isinstance(canonical, dict):
        return
    details = canonical.get("details")
    if not isinstance(details, dict):
        return
    due_date = details.get("due_date")
    if due_date is None or due_date == "":
        return

    raw_labels = _raw_detail_labels(dyn)
    lowered = [label.lower() for label in raw_labels]
    for fragment in _DUE_DATE_LABEL_FRAGMENTS:
        if any(fragment in label for label in lowered):
            return  # An explicit due-date label exists — trust canonical.

    details["due_date"] = None
    logger.info(
        "Post-extraction: nulled fabricated due_date=%r "
        "(no due-date label in raw.details)",
        due_date,
    )


def _raw_detail_labels(dyn: dict[str, Any]) -> list[str]:
    """Collect every label string from raw.details, handling both forms.

    The dynamic model emits `raw.details` as `list[{label, value}]` (the
    RawLabelEntry workaround for Gemini's freeform-object limitation). By
    the time main.py folds it to a dict, this engine-level helper has
    already run. Both the list-of-pairs and the folded-dict shapes are
    accepted so the helper is callable from either site.
    """
    raw = dyn.get("raw") if isinstance(dyn, dict) else None
    if not isinstance(raw, dict):
        return []
    details = raw.get("details")
    labels: list[str] = []
    if isinstance(details, list):
        for item in details:
            if isinstance(item, dict):
                lbl = item.get("label")
                if isinstance(lbl, str):
                    labels.append(lbl)
    elif isinstance(details, dict):
        labels = [k for k in details.keys() if isinstance(k, str)]
    return labels


def _details_mut(dyn: dict[str, Any]) -> dict[str, Any]:
    """Return a mutable reference to `canonical.details`, creating intermediate
    dicts if absent. Used by Pass 3 to patch recovered values in place."""
    ce = dyn.setdefault("canonical", {})
    if not isinstance(ce, dict):
        ce = {}
        dyn["canonical"] = ce
    details = ce.setdefault("details", {})
    if not isinstance(details, dict):
        details = {}
        ce["details"] = details
    return details


def _pass3_targets(
    dyn: dict[str, Any],
    quality: QualityScore,
    field_specs: list[CanonicalFieldSpec],
) -> list[str]:
    """Build the Pass 3 retry list from the current state of the extraction.

    A field is eligible for Pass 3 only when:
      - It's in `CRITICAL_FIELD_KEYS` (or in `quality.invalid_fields`), AND
      - It has an entry in `FIELD_PROMPTS` (Pass 3 needs a prompt + schema), AND
      - The worker asked for it in `field_specs` (no point re-extracting a
        field the org doesn't track).
    """
    spec_keys = {s.field_key for s in field_specs}
    details = dyn.get("canonical", {}).get("details")
    details = details if isinstance(details, dict) else {}

    targets: list[str] = []
    for key in CRITICAL_FIELD_KEYS:
        if key not in FIELD_PROMPTS or key not in spec_keys:
            continue
        value = details.get(key)
        if value is None or value == "":
            targets.append(key)

    for key in quality.invalid_fields:
        if (
            key in FIELD_PROMPTS
            and key in spec_keys
            and key not in targets
        ):
            targets.append(key)

    return targets
