"""Vendor rule tools — category overrides and account mappings."""

from __future__ import annotations

from typing import Any

from shared.repositories.vendor_rule_repo import VendorRuleRepository

from src.main import db, mcp

_repo = VendorRuleRepository(db)


@mcp.tool()
def get_vendor_rules(org_id: str, vendor_name: str) -> dict[str, Any]:
    """Get category overrides and account mappings for a vendor.

    Returns {category_overrides: {...}, account_mapping: {...}} or empty dicts.
    """
    overrides = _repo.get_category_overrides(org_id, vendor_name)
    mapping = _repo.get_account_mapping(org_id, vendor_name)
    return {
        "category_overrides": overrides,
        "account_mapping": mapping,
    }
