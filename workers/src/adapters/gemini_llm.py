"""LlmExtractor and LlmClassifier implementations using Google Gemini.

Adapted from backend/AI_Processing/gemini.py — preserves the exact prompt
templates for extraction (extract_data) and classification
(classify_descriptions_with_llm), including the 52-category list.

Key changes from the original:
- Async interface matching LlmExtractor/LlmClassifier protocols
- Uses google-generativeai SDK configured with API key from Settings
- Supports INVOICE_TEST_MODE for deterministic stubs
- Returns structured ExtractionResult instead of raw dict
- Uses Gemini structured output (response_schema) for reliable field names
"""

from __future__ import annotations

import asyncio
import copy
from typing import Any

import google.generativeai as genai
from google.generativeai.types import GenerationConfig

from src.domain.exceptions import ExtractionError, ProviderError
from src.ports.llm import ExtractionResult, InvoiceExtractionSchema
from src.utils.json_parsing import parse_llm_output
from src.utils.logging import get_logger
from src.utils.retry import adapter_retry, with_timeout

logger = get_logger(__name__)

MODEL_NAME = "models/gemini-2.0-flash"

_genai_configured = False


def _ensure_genai_configured(api_key: str) -> None:
    global _genai_configured  # noqa: PLW0603
    if not _genai_configured:
        genai.configure(api_key=api_key)
        _genai_configured = True


# ---------------------------------------------------------------------------
# Extraction prompt — field names/types are enforced by the response_schema,
# so the prompt focuses on domain rules and extraction guidance.
# ---------------------------------------------------------------------------
EXTRACTION_PROMPT = """\
You are an intelligent invoice data segregator. \
Read the raw text and extract the key invoice metadata and line items.

Extraction rules:
- description must always be extracted. Capture the full product name/description.

- quantity must always be extracted. If the invoice shows "2x" or "2 CS", extract 2.
- If quantity is not explicitly shown, infer it from extended_price / unit_price when possible.
- If a line item has "T/WT =" then replace size with the T/WT value.
- misc_charges includes all charges not captured by subtotal or tax.

Raw invoice text follows:
"""


_GEMINI_UNSUPPORTED_KEYS = {"$defs", "default", "title", "additionalProperties"}


def _make_gemini_schema(model_class: type[Any]) -> dict[str, Any]:
    """Build a Gemini-compatible JSON schema from a Pydantic model.

    Pydantic's ``model_json_schema()`` emits ``$defs``/``$ref`` for nested
    models and ``default`` for optional fields — neither is supported by
    the Gemini API.  This helper resolves all ``$ref`` pointers, strips
    unsupported keys, and converts ``anyOf`` nullables to ``nullable: true``.
    """
    raw = model_class.model_json_schema()
    defs = raw.pop("$defs", {})

    def _resolve(node: dict[str, Any]) -> dict[str, Any]:
        # Resolve $ref
        if "$ref" in node:
            ref_path = node["$ref"]  # e.g. "#/$defs/LineItemSchema"
            ref_name = ref_path.rsplit("/", 1)[-1]
            node = copy.deepcopy(defs[ref_name])

        # Handle anyOf with null (Pydantic nullable pattern)
        if "anyOf" in node:
            non_null = [s for s in node["anyOf"] if s != {"type": "null"}]
            if len(non_null) == 1:
                resolved = _resolve(non_null[0])
                resolved["nullable"] = True
                for k in _GEMINI_UNSUPPORTED_KEYS:
                    node.pop(k, None)
                node.pop("anyOf", None)
                node.update(resolved)
                return node

        # Recurse into properties
        if "properties" in node:
            node["properties"] = {
                k: _resolve(v) for k, v in node["properties"].items()
            }

        # Recurse into array items
        if "items" in node:
            node["items"] = _resolve(node["items"])

        # Strip unsupported keys
        for k in _GEMINI_UNSUPPORTED_KEYS:
            node.pop(k, None)

        return node

    return _resolve(raw)


_EXTRACTION_SCHEMA = _make_gemini_schema(InvoiceExtractionSchema)

CLASSIFICATION_PROMPT = """You are a product classification assistant. \
Your task is to assign each product description into one of the \
following categories:
        COS-SEAFOOD
        COS-KITCHEN ALCOHOL
        COS-N/A BEVERAGES
        COS-LIQUOR
        COS-BEER
        COS-WINE
        COS-BAR CONSUMABLES
        CARTAGE FEES
        COS-MEAT
        COS-POULTRY
        COS-PRODUCE
        COS-DAIRY
        COS-REBATES-FO0D
        COS-OTHER
        COS-MERCHANDISE
        UNIFORMS
        LINEN
        RESTAURANT SUPPLIES
        RESTAURANT SUPPLIES - PAPER PLASTIC
        RESTAURANT SUPPLIES - SMALLWARES
        RESTAURANT SUPPLIES - CHEMICALS
        TO GO SUPPLIES
        R&M <$1,000
        RECURRING MAINTENANCE
        REAL ESTATE & CONSTRUCTION
        MUSIC & ENTERTAINMENT
        BAR EXPENSES
        MISC EXPENSES
        WATER & SEWER
        ELECTRIC
        GAS
        SECURITY SERVICES
        WASTE/RENDERING SERVICES
        TELEPHONE
        PEST CONTROL
        OFFICE SUPPLIES
        DUES & SUBSCRIPTIONS
        TRAVEL-TRANSPORTATION
        TRAVEL-RENTAL CAR
        TRAVEL-LODGING
        TRAVEL-MEALS/EMPLOYEE
        TRAVEL/OTHER
        TEAM MEETINGS
        FOOD & ENTERTAINMENT
        POSTAGE/FREIGHT/COURIER
        MISC G&A
        CONSULTING SERVICES
        LEGAL FEES
        ACCOUNTING FEES
        OTHER PROFESSIONAL FEES
        LIQUOR TAXES & LICENSES
        RESEARCH & DEVELOPMENT
        RESEARCH AND DEVELOPMENT-FOO
        BUILDING MAINTENANCE AND REPAI
        EQUIPMENT RENTAL
        BASE RENT
        842 LEASE EXPENSE
        R/E CONTIGENT RENT
        R/E DEFERRED RENT
        R/E CAM
        R/E TAXES
        FRANCHISE ROYALTY
        BUILDING/PROPERTY INSURANCE
        LIABILITY INSURANCE
        WC INSURANCE
        OTHER INSURANCE
        INTEREST INCOME
        INTEREST EXPENSE
        LATE FEES

        Only respond with a JSON dictionary like:
        {{
        ItemCode1 : Category,
        ItemCode2 : Category
        }}
        NOTE: if any of the itemcodes is None, then set all itemcodes as serial numbers
        Descriptions to classify:
        {desc_block}
        """


def _stub_extraction() -> ExtractionResult:
    return ExtractionResult(
        invoice_info={"number": "TEST-001", "date": "2025-01-01", "total": "0.00"},
        vendor_info={"name": "Test Vendor", "address": "123 Test St"},
        customer_info={"name": "Test Customer", "address": "456 Sample Ave"},
        line_items=[
            {
                "quantity": 1,
                "size": "1",
                "unit": "EA",
                "description": "Test Item",
                "item_code": "TEST-001",
                "unit_price": 0.00,
                "extended_price": 0.00,
            }
        ],
        raw_response="{}",
    )


def _stub_classification(items: list[dict[str, Any]]) -> dict[str, str]:
    mapping: dict[str, str] = {}
    for idx, item in enumerate(items):
        code = item.get("item_code") or f"ITEM-{idx + 1}"
        mapping[str(code)] = "COS-OTHER"
    return mapping


class GeminiLlmExtractor:
    """Extracts structured invoice data from OCR text using Gemini."""

    def __init__(
        self,
        api_key: str,
        test_mode: bool = False,
        timeout: float = 90.0,
        max_retries: int = 3,
    ) -> None:
        self._test_mode = test_mode
        self._timeout = timeout
        self._max_retries = max_retries
        if not test_mode:
            _ensure_genai_configured(api_key)
        self._model_name = MODEL_NAME

    async def _call_gemini(self, prompt: str) -> str:
        """Single Gemini API call with timeout. Raises ProviderError on failure."""
        try:
            result: str = await with_timeout(
                asyncio.to_thread(self._generate, prompt),
                timeout=self._timeout,
                operation_name="Gemini extraction",
            )
            return result
        except ProviderError:
            raise
        except Exception as exc:
            raise ProviderError(f"Gemini extraction failed: {exc}") from exc

    async def extract_invoice_data(self, raw_text: str) -> ExtractionResult:
        if self._test_mode:
            logger.info("Test mode: returning stub extraction")
            return _stub_extraction()

        prompt = EXTRACTION_PROMPT + raw_text
        max_parse_attempts = 2
        last_exc: Exception | None = None

        for parse_attempt in range(1, max_parse_attempts + 1):
            # Provider-level retry (tenacity) wraps each Gemini call
            async for attempt in adapter_retry(max_attempts=self._max_retries):
                with attempt:
                    response_text = await self._call_gemini(prompt)

            logger.debug(
                "Gemini response length=%d chars (attempt %d)",
                len(response_text),
                parse_attempt,
            )

            try:
                parsed = InvoiceExtractionSchema.model_validate_json(response_text)
            except Exception as exc:
                last_exc = exc
                if parse_attempt < max_parse_attempts:
                    logger.warning(
                        "Structured parse failed on attempt %d (%s); retrying",
                        parse_attempt,
                        exc,
                    )
                    continue
                logger.warning(
                    "Structured parse failed on attempt %d (%s); falling back to json5 parser",
                    parse_attempt,
                    exc,
                )
                return self._fallback_parse(response_text)

            return ExtractionResult(
                invoice_info=parsed.invoice_information.model_dump(exclude_none=True),
                vendor_info=parsed.vendor_information.model_dump(exclude_none=True),
                customer_info=parsed.customer_information.model_dump(exclude_none=True),
                line_items=[item.model_dump(exclude_none=True) for item in parsed.line_items],
                raw_response=response_text,
            )

        # Should never reach here, but satisfy type checker
        raise ExtractionError(f"Extraction failed after {max_parse_attempts} attempts: {last_exc}")

    @staticmethod
    def _fallback_parse(response_text: str) -> ExtractionResult:
        """Fall back to lenient json5 parsing if Pydantic validation fails."""
        parsed = parse_llm_output(response_text)
        if not parsed or not isinstance(parsed, dict):
            logger.error(
                "Gemini response could not be parsed (type=%s, response_len=%d). "
                "Raw response (first 1000 chars): %s",
                type(parsed).__name__,
                len(response_text),
                response_text[:1000],
            )
            raise ExtractionError(
                f"Gemini returned empty or unparseable extraction result "
                f"(response_len={len(response_text)})"
            )

        # Handle both old-style ("Invoice Information") and new-style ("invoice_information") keys
        invoice_info = parsed.get("Invoice Information") or parsed.get(
            "invoice_information", {}
        )
        vendor_info = parsed.get("Vendor Information") or parsed.get(
            "vendor_information", {}
        )
        customer_info = parsed.get("Customer Information") or parsed.get(
            "customer_information", {}
        )

        return ExtractionResult(
            invoice_info=invoice_info,
            vendor_info=vendor_info,
            customer_info=customer_info,
            line_items=parsed.get("line_items", []),
            raw_response=response_text,
        )

    def _generate(self, prompt: str) -> str:
        model = genai.GenerativeModel(self._model_name)
        response = model.generate_content(
            prompt,
            generation_config=GenerationConfig(
                temperature=0,
                max_output_tokens=8192,
                response_mime_type="application/json",
                response_schema=_EXTRACTION_SCHEMA,
            ),
        )
        # Check for truncation / safety blocks before accessing .text
        if response.candidates:
            finish_reason = response.candidates[0].finish_reason
            # finish_reason 1=STOP (normal), 2=MAX_TOKENS, 3=SAFETY, 4=RECITATION
            if finish_reason != 1:
                logger.warning(
                    "Gemini extraction finish_reason=%s (expected STOP=1); "
                    "response may be truncated or blocked",
                    finish_reason,
                )
                if finish_reason == 2:
                    raise ProviderError(
                        "Gemini extraction truncated (MAX_TOKENS) — "
                        "invoice may have too many line items for a single call"
                    )
        result: str = response.text
        return result


class GeminiLlmClassifier:
    """Classifies line item descriptions into GL categories using Gemini."""

    def __init__(
        self,
        api_key: str,
        test_mode: bool = False,
        timeout: float = 90.0,
        max_retries: int = 3,
    ) -> None:
        self._test_mode = test_mode
        self._timeout = timeout
        self._max_retries = max_retries
        if not test_mode:
            _ensure_genai_configured(api_key)
        self._model_name = MODEL_NAME

    async def _call_gemini(self, prompt: str) -> str:
        """Single Gemini API call with timeout. Raises ProviderError on failure."""
        try:
            result: str = await with_timeout(
                asyncio.to_thread(self._generate, prompt),
                timeout=self._timeout,
                operation_name="Gemini classification",
            )
            return result
        except ProviderError:
            raise
        except Exception as exc:
            raise ProviderError(f"Gemini classification failed: {exc}") from exc

    async def classify_items(
        self, items: list[dict[str, Any]]
    ) -> dict[str, str]:
        if self._test_mode:
            logger.info("Test mode: returning stub classification")
            return _stub_classification(items)

        if not items:
            return {}

        desc_block = "\n".join(
            f"{item.get('item_code', f'ITEM-{i+1}')} : {item.get('description', '')}"
            for i, item in enumerate(items)
        )
        prompt = CLASSIFICATION_PROMPT.format(desc_block=desc_block)

        async for attempt in adapter_retry(max_attempts=self._max_retries):
            with attempt:
                response_text = await self._call_gemini(prompt)

        parsed = parse_llm_output(response_text)
        if not isinstance(parsed, dict):
            logger.warning("Classification returned non-dict; defaulting to empty")
            return {}

        return {str(k): str(v) for k, v in parsed.items()}

    def _generate(self, prompt: str) -> str:
        model = genai.GenerativeModel(self._model_name)
        response = model.generate_content(
            prompt,
            generation_config=GenerationConfig(temperature=0),
        )
        result: str = response.text
        return result
