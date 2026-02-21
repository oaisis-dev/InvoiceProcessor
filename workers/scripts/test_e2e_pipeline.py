"""End-to-end pipeline test with a real sample invoice.

Uploads a sample PDF to GCS, creates an invoice record in Supabase, then runs
the full 5-step pipeline: rotate → OCR → extract → validate → classify.
"""

import asyncio
import sys
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

from src.adapters.gcs_storage import GcsFileStorage  # noqa: E402
from src.adapters.gemini_llm import GeminiLlmClassifier, GeminiLlmExtractor  # noqa: E402
from src.adapters.google_vision_ocr import GoogleVisionOcrProvider  # noqa: E402
from src.config import get_settings  # noqa: E402
from src.pipeline.orchestrator import InvoicePipeline  # noqa: E402
from src.pipeline.steps.classify import ClassifyStep  # noqa: E402
from src.pipeline.steps.extract import ExtractStep  # noqa: E402
from src.pipeline.steps.ocr import OcrStep  # noqa: E402
from src.pipeline.steps.rotate_pdf import RotatePdfStep  # noqa: E402
from src.pipeline.steps.validate import ValidateStep  # noqa: E402
from src.repositories.base import SupabaseClientManager  # noqa: E402
from src.repositories.invoice_repo import InvoiceRepository  # noqa: E402
from src.repositories.line_item_repo import LineItemRepository  # noqa: E402
from src.repositories.processing_job_repo import ProcessingJobRepository  # noqa: E402
from src.repositories.vendor_rule_repo import VendorRuleRepository  # noqa: E402
from src.vendors.account_mapping import AccountMapper  # noqa: E402


async def main() -> None:
    s = get_settings()

    # Pick a sample invoice (use first argument if provided, else default)
    sample_dir = Path("sample_invoices")
    if len(sys.argv) > 1:
        invoice_file = sample_dir / sys.argv[1]
    else:
        # Default to one with typical structure
        invoice_file = sample_dir / "invoice_sysco.pdf"
        if not invoice_file.exists():
            # Fallback to first available
            pdfs = list(sample_dir.glob("*.pdf"))
            if not pdfs:
                print("ERROR: No sample invoices found in sample_invoices/")
                return
            invoice_file = pdfs[0]

    if not invoice_file.exists():
        print(f"ERROR: {invoice_file} not found")
        return

    print(f"Testing with: {invoice_file.name}")
    print(f"File size: {invoice_file.stat().st_size / 1024:.1f} KB")

    # Read PDF bytes
    pdf_bytes = invoice_file.read_bytes()

    # Set up dependencies
    db = SupabaseClientManager(s.supabase_url, s.supabase_service_role_key)
    invoice_repo = InvoiceRepository(db)
    line_item_repo = LineItemRepository(db)
    job_repo = ProcessingJobRepository(db)
    vendor_rule_repo = VendorRuleRepository(db)

    storage = GcsFileStorage(s.gcs_bucket_name, s.gcp_project_id)
    ocr_provider = GoogleVisionOcrProvider()
    extractor = GeminiLlmExtractor(api_key=s.gemini_api_key, test_mode=False)
    classifier = GeminiLlmClassifier(api_key=s.gemini_api_key, test_mode=False)
    account_mapper = AccountMapper(vendor_rule_repo)

    # Wire up pipeline
    steps = [
        RotatePdfStep(storage, invoice_repo),
        OcrStep(storage, ocr_provider, invoice_repo),
        ExtractStep(extractor, invoice_repo, line_item_repo),
        ValidateStep(invoice_repo, line_item_repo),
        ClassifyStep(classifier, line_item_repo, account_mapper),
    ]
    pipeline = InvoicePipeline(steps, invoice_repo, job_repo)

    # Use the test org/invoice we seeded earlier
    ORG_ID = "00000000-0000-0000-0000-000000000001"
    INVOICE_ID = "00000000-0000-0000-0000-000000000010"

    # Upload PDF to GCS
    stored_path = f"invoices/test/{invoice_file.name}"
    print(f"\n[1/6] Uploading to GCS: gs://{s.gcs_bucket_name}/{stored_path}")
    await storage.upload(stored_path, pdf_bytes, "application/pdf")
    print("OK Upload complete")

    # Update invoice record with the new file
    print("\n[2/6] Updating invoice record in Supabase")
    db.client.table("invoices").update({
        "status": "queued",
        "stored_path": stored_path,
        "original_filename": invoice_file.name,
        "progress": 0,
        "raw_text": None,
        "metadata": {},
    }).eq("id", INVOICE_ID).execute()
    print("OK Invoice record updated")

    # Run the pipeline
    print(f"\n[3/6] Running pipeline for invoice {INVOICE_ID}")
    print("=" * 60)
    await pipeline.process(INVOICE_ID, ORG_ID, attempt=1)
    print("=" * 60)
    print("OK Pipeline complete")

    # Fetch and display results
    print("\n[4/6] Fetching results from Supabase")
    inv = db.client.table("invoices").select("*").eq("id", INVOICE_ID).single().execute()
    invoice_data = inv.data

    print("\n[5/6] Invoice Summary")
    print(f"  Status: {invoice_data['status']}")
    print(f"  Progress: {invoice_data['progress']}%")
    print(f"  Vendor: {invoice_data.get('vendor_name', 'N/A')}")
    print(f"  Invoice #: {invoice_data.get('invoice_number', 'N/A')}")
    print(f"  Date: {invoice_data.get('invoice_date', 'N/A')}")
    print(f"  Total: ${invoice_data.get('total_amount', 0):.2f}")
    if invoice_data.get('error_message'):
        print(f"  Error: {invoice_data['error_message']}")

    # Fetch line items
    items_result = db.client.table("invoice_line_items").select("*").eq(
        "invoice_id", INVOICE_ID
    ).order("sort_order").execute()
    items = items_result.data

    print(f"\n[6/6] Line Items ({len(items)} total)")
    print("-" * 80)
    for item in items[:10]:  # Show first 10
        desc = item.get('description', 'N/A')[:40]
        category = item.get('category', 'N/A')
        price = item.get('extended_price', 0)
        account = item.get('account', 'N/A')
        print(f"  {desc:40} | {category:20} | ${price:8.2f} | Acct: {account}")
    if len(items) > 10:
        print(f"  ... and {len(items) - 10} more items")

    print("\n" + "=" * 80)
    print("E2E TEST COMPLETE!")
    print("=" * 80)


if __name__ == "__main__":
    asyncio.run(main())
