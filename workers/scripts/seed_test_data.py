"""Seed minimal test data: one org + one invoice for manual pipeline testing."""

from dotenv import load_dotenv

load_dotenv()

from src.config import get_settings  # noqa: E402
from src.repositories.base import SupabaseClientManager  # noqa: E402

s = get_settings()
db = SupabaseClientManager(s.supabase_url, s.supabase_service_role_key)

ORG_ID = "00000000-0000-0000-0000-000000000001"
INVOICE_ID = "00000000-0000-0000-0000-000000000010"

# 1. Create test org (if not exists)
existing = db.client.table("organizations").select("id").eq("id", ORG_ID).maybe_single().execute()
if existing and existing.data:
    print(f"Org already exists: {ORG_ID}")
else:
    db.client.table("organizations").insert({
        "id": ORG_ID,
        "name": "Test Organization",
        "slug": "test-org",
    }).execute()
    print(f"Created org: {ORG_ID}")

# 2. Create test invoice (if not exists)
existing = db.client.table("invoices").select("id").eq("id", INVOICE_ID).maybe_single().execute()
if existing and existing.data:
    print(f"Invoice already exists: {INVOICE_ID}")
else:
    db.client.table("invoices").insert({
        "id": INVOICE_ID,
        "org_id": ORG_ID,
        "status": "queued",
        "source": "web_upload",
        "original_filename": "test-invoice.pdf",
        "stored_path": "invoices/test/test-invoice.pdf",
        "metadata": {},
    }).execute()
    print(f"Created invoice: {INVOICE_ID}")

# 3. Verify
inv = (
    db.client.table("invoices")
    .select("id, status, progress, original_filename")
    .eq("id", INVOICE_ID)
    .single()
    .execute()
)
print(f"\nInvoice state: {inv.data}")
print("\nTest data ready! Use these IDs:")
print(f"  ORG_ID:     {ORG_ID}")
print(f"  INVOICE_ID: {INVOICE_ID}")
