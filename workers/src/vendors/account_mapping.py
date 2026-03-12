"""Category -> GL account mapper.

Reads account mapping from vendor_rules DB table (category_overrides JSONB).
Falls back to empty mapping if no vendor rule found.
"""

from __future__ import annotations

from typing import Any

from shared.repositories.vendor_rule_repo import VendorRuleRepository

from src.utils.logging import get_logger

logger = get_logger(__name__)


class AccountMapper:
    """Maps line item categories to GL account/sub_account numbers."""

    def __init__(self, vendor_rule_repo: VendorRuleRepository) -> None:
        self._repo = vendor_rule_repo

    def apply_mapping(
        self,
        line_items: list[dict[str, Any]],
        org_id: str,
        vendor_name: str,
    ) -> list[dict[str, Any]]:
        """Apply account mapping to line items based on their category."""
        mapping = self._repo.get_account_mapping(org_id, vendor_name)

        if not mapping:
            logger.info("No account mapping found for org=%s vendor=%s", org_id, vendor_name)
            return line_items

        for item in line_items:
            category = item.get("category")
            if category and category in mapping:
                item["account"] = mapping[category].get("account")
                item["sub_account"] = mapping[category].get("sub_account")
            else:
                item["account"] = None
                item["sub_account"] = None

        logger.info(
            "Applied account mapping to %d items (org=%s, vendor=%s)",
            len(line_items),
            org_id,
            vendor_name,
        )
        return line_items
