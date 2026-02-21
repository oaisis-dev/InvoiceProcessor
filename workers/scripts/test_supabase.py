"""Quick script to verify Supabase connection and check schema."""

from dotenv import load_dotenv

load_dotenv()

from src.config import get_settings  # noqa: E402
from src.repositories.base import SupabaseClientManager  # noqa: E402

s = get_settings()
print(f"URL: {s.supabase_url}")

db = SupabaseClientManager(s.supabase_url, s.supabase_service_role_key)

# Test 1: Check organizations table
print("\n--- organizations ---")
result = db.client.table("organizations").select("id, name").limit(5).execute()
print(f"Rows: {len(result.data)}")
for row in result.data:
    print(f"  {row['id']}: {row['name']}")

# Test 2: Check invoices table
print("\n--- invoices ---")
result = db.client.table("invoices").select("id, status, original_filename").limit(5).execute()
print(f"Rows: {len(result.data)}")
for row in result.data:
    print(f"  {row['id']}: {row['status']} — {row['original_filename']}")

# Test 3: Check if progress column exists (from migration 0002)
print("\n--- migration 0002 check ---")
try:
    result = db.client.table("invoices").select("progress").limit(1).execute()
    print("progress column: EXISTS")
except Exception as e:
    print(f"progress column: MISSING ({e})")

# Test 4: Check RPC functions
print("\n--- RPC functions ---")
try:
    db.client.rpc(
        "acquire_processing_lock",
        {"p_invoice_id": "00000000-0000-0000-0000-000000000000"},
    ).execute()
    print("acquire_processing_lock: EXISTS")
except Exception as e:
    if "not found" in str(e).lower() or "does not exist" in str(e).lower():
        print("acquire_processing_lock: MISSING")
    else:
        print(f"acquire_processing_lock: EXISTS (returned error: {e})")

print("\nDone!")
