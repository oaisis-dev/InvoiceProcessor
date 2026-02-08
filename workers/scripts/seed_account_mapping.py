"""
One-time script to load AccountsMapping.csv into vendor_rules.category_overrides.

Usage:
    python scripts/seed_account_mapping.py <csv_path> <org_id> <vendor_name>

Example:
    python scripts/seed_account_mapping.py ../backend/config/AccountsMapping.csv \
        "00000000-0000-0000-0000-000000000001" "sysco"

CSV format expected:
    category,account,Sub
    COS-FOOD,5000,10
    COS-BEVERAGE,5000,20
    ...
"""

import csv
import json
import sys

from dotenv import load_dotenv

from src.config import get_settings
from src.repositories.base import SupabaseClientManager


def load_mapping_from_csv(csv_path: str) -> dict[str, dict[str, int]]:
    """Parse CSV into {category: {account: int, sub_account: int}} dict."""
    mapping: dict[str, dict[str, int]] = {}
    with open(csv_path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            category = (row.get("category") or "").strip()
            account = (row.get("account") or "").strip()
            sub = (row.get("Sub") or "").strip()
            if category and account and sub:
                try:
                    mapping[category] = {
                        "account": int(account),
                        "sub_account": int(sub),
                    }
                except ValueError:
                    print(f"  Skipped row with non-integer values: {row}")
    return mapping


def seed(csv_path: str, org_id: str, vendor_name: str) -> None:
    load_dotenv()
    settings = get_settings()
    db = SupabaseClientManager(settings.supabase_url, settings.supabase_service_role_key)

    mapping = load_mapping_from_csv(csv_path)
    print(f"Loaded {len(mapping)} categories from {csv_path}")

    # Upsert vendor_rules row
    result = (
        db.client.table("vendor_rules")
        .select("id")
        .eq("org_id", org_id)
        .ilike("vendor_name", vendor_name)
        .maybe_single()
        .execute()
    )

    if result.data:
        # Update existing rule
        rule_id = result.data["id"]
        db.client.table("vendor_rules").update(
            {"category_overrides": mapping}
        ).eq("id", rule_id).execute()
        print(f"Updated vendor_rules row {rule_id}")
    else:
        # Insert new rule
        db.client.table("vendor_rules").insert(
            {
                "org_id": org_id,
                "vendor_name": vendor_name,
                "category_overrides": mapping,
            }
        ).execute()
        print(f"Inserted new vendor_rules row for {vendor_name}")

    print("Done.")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        print(__doc__)
        sys.exit(1)
    seed(sys.argv[1], sys.argv[2], sys.argv[3])
