"""CategoryAssigner -- assign categories to line items via priority-ordered rules.

Supports runtime fallback: checks org rules first, then system rules.

Precedence (within each tier):
  vendor item-code exact > vendor description > vendor section
  > global item-code exact > global description > global section
  > unresolved
"""

from __future__ import annotations

import re
from typing import Any

from shared.normalization._utils import normalize_text, vendor_matches
from shared.normalization.types import CategoryResult


class CategoryAssigner:
    """Assign categories to normalized line items using org rules, falling back to system.

    Constructor:
        org_rules: list of OrgCategoryRule objects (checked first)
        org_categories: list of OrgCategory objects
        system_rules: list of SystemCategoryRule objects (fallback)
        system_categories: list of SystemCategory objects (fallback)
    """

    def __init__(
        self,
        org_rules: list[Any],
        org_categories: list[Any],
        system_rules: list[Any] | None = None,
        system_categories: list[Any] | None = None,
    ) -> None:
        self._org_rules = sorted(org_rules, key=lambda r: r.priority, reverse=True)
        self._system_rules = sorted(system_rules or [], key=lambda r: r.priority, reverse=True)
        # Merge category maps — org overrides system for same ID
        self._category_map: dict[str, Any] = {}
        for c in (system_categories or []):
            self._category_map[c.id] = c
        for c in org_categories:
            self._category_map[c.id] = c

    def assign(
        self,
        line_item_normalized: dict[str, Any],
        vendor_name: str | None = None,
    ) -> CategoryResult:
        """Assign a category to a single normalized line item.

        Checks org rules first, then falls back to system rules.
        """
        # Try org rules first
        result = self._match_in(
            self._org_rules, line_item_normalized, vendor_name, "org"
        )
        if result:
            return result

        # Fall back to system rules
        result = self._match_in(
            self._system_rules, line_item_normalized, vendor_name, "system_fallback"
        )
        if result:
            return result

        return CategoryResult(status="unresolved")

    def _match_in(
        self,
        rules: list[Any],
        line_item_normalized: dict[str, Any],
        vendor_name: str | None,
        source: str,
    ) -> CategoryResult | None:
        """Try to assign a category from a list of rules."""
        description = str(line_item_normalized.get("description", ""))
        item_code = str(line_item_normalized.get("item_code", ""))

        for rule in rules:
            if not rule.is_active:
                continue

            if rule.vendor_name_pattern:
                if not vendor_name:
                    continue
                if not self._vendor_matches(vendor_name, rule.vendor_name_pattern):
                    continue

            if rule.match_source == "item_code":
                target = item_code
            elif rule.match_source == "description":
                target = description
            elif rule.match_source == "section":
                target = description
            else:
                continue

            if self._matches(target, rule.match_value, rule.match_mode):
                cat = self._category_map.get(rule.category_id)
                return CategoryResult(
                    status="matched",
                    category_id=rule.category_id,
                    category_code=cat.code if cat else None,
                    rule_id=rule.id,
                    source=source,
                    default_account=getattr(cat, "default_account", None) if cat else None,
                    default_sub_account=getattr(cat, "default_sub_account", None) if cat else None,
                )

        return None

    def lookup_account_by_code(self, category_code: str) -> CategoryResult:
        """Look up account info for a category code (e.g. LLM-assigned) without rule matching."""
        for cat in self._category_map.values():
            if cat.code and cat.code.lower() == category_code.lower():
                return CategoryResult(
                    status="matched",
                    category_id=cat.id,
                    category_code=cat.code,
                    source="category_lookup",
                    default_account=getattr(cat, "default_account", None),
                    default_sub_account=getattr(cat, "default_sub_account", None),
                )
        return CategoryResult(status="unresolved")

    @staticmethod
    def _matches(target: str, match_value: str, match_mode: str) -> bool:
        if not target:
            return False
        if match_mode == "exact":
            return target.lower() == match_value.lower()
        elif match_mode == "contains":
            return match_value.lower() in target.lower()
        elif match_mode == "regex":
            try:
                return bool(re.search(match_value, target, re.IGNORECASE))
            except re.error:
                return False
        elif match_mode == "normalized_exact":
            return normalize_text(target) == normalize_text(match_value)
        return False

    @staticmethod
    def _vendor_matches(vendor_name: str, pattern: str) -> bool:
        return vendor_matches(vendor_name, pattern)
