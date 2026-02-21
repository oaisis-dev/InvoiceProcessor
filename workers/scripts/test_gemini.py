"""Quick test for Gemini LLM extraction and classification."""

import asyncio

from dotenv import load_dotenv

load_dotenv()

from src.adapters.gemini_llm import GeminiLlmClassifier, GeminiLlmExtractor  # noqa: E402
from src.config import get_settings  # noqa: E402


async def main() -> None:
    s = get_settings()
    print(f"API key: {s.gemini_api_key[:10]}...{s.gemini_api_key[-4:]}")

    # Test 1: Extraction
    print("\n--- Extraction ---")
    extractor = GeminiLlmExtractor(api_key=s.gemini_api_key, test_mode=False)
    sample_text = """
    INVOICE #INV-2025-0042
    Date: January 15, 2025
    Due Date: February 14, 2025

    From: Acme Foods Inc.
    123 Supply Chain Blvd, Chicago IL 60601
    Phone: (312) 555-0100

    Bill To: Test Restaurant LLC
    456 Main Street, New York NY 10001

    Item Code  Description              Qty  Unit Price  Extended
    ACM-001    Premium Ground Beef 80/20  10   $4.50      $45.00
    ACM-002    Fresh Atlantic Salmon      5    $12.00     $60.00
    ACM-003    Organic Mixed Greens       8    $3.25      $26.00

    Subtotal: $131.00
    Tax: $11.14
    Total: $142.14
    """

    result = await extractor.extract_invoice_data(sample_text)
    print(f"Invoice #: {result.invoice_info.get('number')}")
    print(f"Vendor: {result.vendor_info.get('name')}")
    print(f"Total: {result.invoice_info.get('total')}")
    print(f"Line items: {len(result.line_items)}")
    for item in result.line_items:
        print(f"  - {item.get('description')}: ${item.get('extended_price')}")

    # Test 2: Classification
    print("\n--- Classification ---")
    classifier = GeminiLlmClassifier(api_key=s.gemini_api_key, test_mode=False)
    items = [
        {"item_code": "ACM-001", "description": "Premium Ground Beef 80/20"},
        {"item_code": "ACM-002", "description": "Fresh Atlantic Salmon"},
        {"item_code": "ACM-003", "description": "Organic Mixed Greens"},
    ]
    classification = await classifier.classify_items(items)
    for code, category in classification.items():
        print(f"  {code} -> {category}")

    print("\nGemini OK!")


asyncio.run(main())
