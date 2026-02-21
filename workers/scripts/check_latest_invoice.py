"""Check latest invoices in Supabase database."""
import os
import sys

# Set PYTHONPATH
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from dotenv import load_dotenv

load_dotenv()

from src.config import get_settings  # noqa: E402
from src.repositories.base import SupabaseClientManager  # noqa: E402


def main():
    s = get_settings()
    db = SupabaseClientManager(s.supabase_url, s.supabase_service_role_key)

    print("\n" + "="*80)
    print("📧 Latest Email Ingestions (last 5):")
    print("="*80)

    result = db.client.table("email_ingestions").select(
        "id, received_at, subject, from_address, status, error_message"
    ).order("received_at", desc=True).limit(5).execute()

    if not result.data:
        print("  No email ingestions found")
    else:
        for row in result.data:
            print(f"\n  ID: {row['id'][:8]}...")
            print(f"  Time: {row['received_at']}")
            print(f"  From: {row['from_address']}")
            print(f"  Subject: {row.get('subject', 'N/A')}")
            print(f"  Status: {row['status']}")
            if row.get('error_message'):
                print(f"  ❌ Error: {row['error_message']}")

    print("\n" + "="*80)
    print("📄 Latest Invoices (last 5):")
    print("="*80)

    result = db.client.table("invoices").select(
        "id, created_at, status, source, progress, original_filename, vendor_name, total_amount"
    ).order("created_at", desc=True).limit(5).execute()

    if not result.data:
        print("  No invoices found")
    else:
        for row in result.data:
            status_emoji = {
                "uploaded": "📤", "queued": "⏳", "processing": "⚙️",
                "ready_for_review": "✅", "failed": "❌"
            }.get(row['status'], "•")

            print(f"\n  {status_emoji} ID: {row['id'][:8]}...")
            print(f"  Created: {row['created_at']}")
            print(f"  Status: {row['status']} ({row.get('progress', 0)}% complete)")
            print(f"  Source: {row['source']}")
            print(f"  File: {row.get('original_filename', 'N/A')}")
            if row.get('vendor_name'):
                print(f"  Vendor: {row['vendor_name']} | Total: ${row.get('total_amount', 0):.2f}")

    print("\n" + "="*80)
    print("✅ Database check complete!")
    print("="*80 + "\n")

if __name__ == "__main__":
    main()
