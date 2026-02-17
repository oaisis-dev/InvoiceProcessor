"""LlmExtractor and LlmClassifier implementations using Google Gemini.

Adapted from backend/AI_Processing/gemini.py — preserves the exact prompt
templates for extraction (extract_data) and classification
(classify_descriptions_with_llm), including the 52-category list.

Key changes from the original:
- Async interface matching LlmExtractor/LlmClassifier protocols
- Uses google-generativeai SDK configured with API key from Settings
- Supports INVOICE_TEST_MODE for deterministic stubs
- Returns structured ExtractionResult instead of raw dict
"""

from __future__ import annotations

import asyncio
from typing import Any

import google.generativeai as genai

from src.domain.exceptions import ExtractionError, ProviderError
from src.ports.llm import ExtractionResult
from src.utils.json_parsing import parse_llm_output
from src.utils.logging import get_logger

logger = get_logger(__name__)

MODEL_NAME = "models/gemini-2.0-flash"

_genai_configured = False


def _ensure_genai_configured(api_key: str) -> None:
    global _genai_configured  # noqa: PLW0603
    if not _genai_configured:
        genai.configure(api_key=api_key)
        _genai_configured = True

EXTRACTION_PROMPT = """You are an intelligent invoice data segregator. \
Your task is to read the raw text and extract the key invoice metadata \
and line items, then output structured JSON.

Output a JSON object with these keys:

"Invoice Information":
  - number, date, due_date, purchase_order, subtotal
  - misc_charges (includes all other charges visible in the invoice)
  - tax, total, terms, manifest_number, delivery_type, driver

"Vendor Information":
  - name, id, address, phone, additional_info, remit_to

"Customer Information":
  - name, id, address, phone, additional_info

"line_items": an array of objects, each with EXACTLY these keys:
  - quantity (number — the ordered/delivered quantity; always extract this)
  - pack (number)
  - size (number)
  - unit (string — e.g. LB, OZ, CS, EA, GAL)
  - description (string)
  - item_code (string — the vendor product/item code)
  - unit_price (number)
  - extended_price (number)

IMPORTANT line_items rules:
- Always use the exact key names above (e.g. "quantity" not "qty", "item_code" not "code").
- quantity must be a number, not a string. If the invoice shows "2x" or "2 CS", extract 2.
- If a line item has "T/WT =" then replace size value with the T/WT value.
- If quantity is not explicitly shown, infer it from extended_price / unit_price when possible.

Raw invoice text follows:
"""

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

    def __init__(self, api_key: str, test_mode: bool = False) -> None:
        self._test_mode = test_mode
        if not test_mode:
            _ensure_genai_configured(api_key)
        self._model_name = MODEL_NAME

    async def extract_invoice_data(self, raw_text: str) -> ExtractionResult:
        if self._test_mode:
            logger.info("Test mode: returning stub extraction")
            return _stub_extraction()

        try:
            response_text = await asyncio.to_thread(
                self._generate, EXTRACTION_PROMPT + raw_text
            )
        except Exception as exc:
            logger.error("Gemini extraction failed: %s", exc)
            raise ProviderError(f"Gemini extraction failed: {exc}") from exc

        parsed = parse_llm_output(response_text)
        if not parsed:
            raise ExtractionError("Gemini returned empty or unparseable extraction result")

        return ExtractionResult(
            invoice_info=parsed.get("Invoice Information", {}),
            vendor_info=parsed.get("Vendor Information", {}),
            customer_info=parsed.get("Customer Information", {}),
            line_items=parsed.get("line_items", []),
            raw_response=response_text,
        )

    def _generate(self, prompt: str) -> str:
        model = genai.GenerativeModel(self._model_name)
        response = model.generate_content(prompt)
        result: str = response.text
        return result


class GeminiLlmClassifier:
    """Classifies line item descriptions into GL categories using Gemini."""

    def __init__(self, api_key: str, test_mode: bool = False) -> None:
        self._test_mode = test_mode
        if not test_mode:
            _ensure_genai_configured(api_key)
        self._model_name = MODEL_NAME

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

        try:
            response_text = await asyncio.to_thread(self._generate, prompt)
        except Exception as exc:
            logger.error("Gemini classification failed: %s", exc)
            raise ProviderError(f"Gemini classification failed: {exc}") from exc

        parsed = parse_llm_output(response_text)
        if not isinstance(parsed, dict):
            logger.warning("Classification returned non-dict; defaulting to empty")
            return {}

        return {str(k): str(v) for k, v in parsed.items()}

    def _generate(self, prompt: str) -> str:
        model = genai.GenerativeModel(self._model_name)
        response = model.generate_content(prompt)
        result: str = response.text
        return result
