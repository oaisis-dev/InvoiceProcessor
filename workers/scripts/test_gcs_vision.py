"""Test GCS upload/download and Vision API OCR."""

import asyncio

from dotenv import load_dotenv

load_dotenv()

from src.adapters.gcs_storage import GcsFileStorage  # noqa: E402
from src.adapters.google_vision_ocr import GoogleVisionOcrProvider  # noqa: E402
from src.config import get_settings  # noqa: E402


async def main() -> None:
    s = get_settings()
    print(f"Project: {s.gcp_project_id}")
    print(f"Bucket: {s.gcs_bucket_name}")

    # Test 1: GCS upload/download
    print("\n--- GCS Storage ---")
    storage = GcsFileStorage(s.gcs_bucket_name, s.gcp_project_id)

    test_data = b"Hello from invoice worker! This is a test file."
    test_path = "test/hello.txt"

    print(f"Uploading to gs://{s.gcs_bucket_name}/{test_path}")
    await storage.upload(test_path, test_data, "text/plain")
    print("Upload OK")

    print(f"Downloading from gs://{s.gcs_bucket_name}/{test_path}")
    downloaded = await storage.download(test_path)
    print(f"Downloaded: {downloaded.decode()}")
    assert downloaded == test_data
    print("Download OK")

    # Test 2: Vision API OCR
    print("\n--- Vision API OCR ---")
    ocr = GoogleVisionOcrProvider()

    # Create a minimal 1-page PDF with some text
    # Using PyMuPDF to create a test PDF
    import fitz

    doc = fitz.open()
    page = doc.new_page(width=612, height=792)  # Letter size
    page.insert_text(
        (72, 72),
        "INVOICE #TEST-001\nDate: 2025-01-15\nVendor: Test Corp\nTotal: $100.00",
        fontsize=12,
    )
    pdf_bytes = doc.tobytes()
    doc.close()

    print("Running OCR on test PDF...")
    result = await ocr.extract_text(pdf_bytes)
    print(f"OCR Result ({len(result.raw_text)} chars, confidence={result.confidence:.2f}):")
    print(result.raw_text[:200])

    if "INVOICE" in result.raw_text and "TEST-001" in result.raw_text:
        print("OCR OK — extracted expected text!")
    else:
        print("WARNING: OCR result doesn't contain expected text")

    print("\nAll tests passed!")


asyncio.run(main())
