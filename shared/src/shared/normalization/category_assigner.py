"""CategoryAssigner -- assign categories to line items via priority-ordered rules.

Precedence:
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
    """Assign categories to normalized line items using org rules.

    Constructor:
        rules: list of OrgCategoryRule (or SystemCategoryRule) objects
        categories: list of OrgCategory (or SystemCategory) objects
    """

    def __init__(self, rules: list[Any], categories: list[Any]) -> None:
        self._rules = sorted(rules, key=lambda r: r.priority, reverse=True)
        self._category_map: dict[str, Any] = {c.id: c for c in categories}

    def assign(
        self,
        line_item_normalized: dict[str, Any],
        vendor_name: str | None = None,
    ) -> CategoryResult:
        """Assign a category to a single normalized line item.

        Uses: description, item_code from the normalized payload.
        """
        description = str(line_item_normalized.get("description", ""))
        item_code = str(line_item_normalized.get("item_code", ""))

        for rule in self._rules:
            if not rule.is_active:
                continue

            # Vendor filter
            if rule.vendor_name_pattern:
                if not vendor_name:
                    continue
                if not self._vendor_matches(vendor_name, rule.vendor_name_pattern):
                    continue

            # Match source
            if rule.match_source == "item_code":
                target = item_code
            elif rule.match_source == "description":
                target = description
            elif rule.match_source == "section":
                # Section-level rules match on description as fallback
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
