"""Business logic for org categories + category rules — CRUD + lazy copy."""

from __future__ import annotations

from typing import Any

from shared.models import OrgCategory, OrgCategoryRule, SystemCategory
from shared.repositories.org_category_repo import OrgCategoryRepository
from shared.repositories.org_category_rule_repo import OrgCategoryRuleRepository
from shared.repositories.system_category_repo import SystemCategoryRepository


class OrgCategoryService:
    def __init__(
        self,
        category_repo: OrgCategoryRepository,
        rule_repo: OrgCategoryRuleRepository,
        system_category_repo: SystemCategoryRepository,
        *,
        bump_config_version: Any = None,
    ) -> None:
        self._cat_repo = category_repo
        self._rule_repo = rule_repo
        self._sys_repo = system_category_repo
        self._bump = bump_config_version

    # -- Category reads --

    def list_active_categories(self, org_id: str) -> list[OrgCategory]:
        return self._cat_repo.list_active(org_id)

    def get_system_categories(self) -> list[SystemCategory]:
        return self._sys_repo.list_active()

    # -- Lazy copy-on-reference for categories --

    def ensure_org_category(
        self, org_id: str, system_category_id: str
    ) -> OrgCategory:
        sys_cat = self._sys_repo.get_by_id(system_category_id)
        if sys_cat is None:
            raise ValueError(f"System category {system_category_id} not found")

        existing = self._cat_repo.find_by_code(org_id, sys_cat.code)
        if existing:
            return existing

        return self._cat_repo.create(
            {
                "org_id": org_id,
                "source_system_category_id": system_category_id,
                "code": sys_cat.code,
                "display_name": sys_cat.display_name,
                "description": sys_cat.description,
                "default_account": sys_cat.default_account,
                "default_sub_account": sys_cat.default_sub_account,
                "sort_order": sys_cat.sort_order,
            }
        )

    # -- Category writes --

    def create_category(self, org_id: str, data: dict[str, Any]) -> OrgCategory:
        data["org_id"] = org_id
        result = self._cat_repo.create(data)
        self._bump_version(org_id)
        return result

    def update_category(
        self, org_id: str, category_id: str, data: dict[str, Any]
    ) -> OrgCategory:
        result = self._cat_repo.update(org_id, category_id, data)
        self._bump_version(org_id)
        return result

    def delete_category(self, org_id: str, category_id: str) -> None:
        self._cat_repo.delete(org_id, category_id)
        self._bump_version(org_id)

    # -- Rule reads --

    def list_active_rules(self, org_id: str) -> list[OrgCategoryRule]:
        return self._rule_repo.list_active(org_id)

    # -- Rule writes --

    def create_rule(
        self,
        org_id: str,
        data: dict[str, Any],
        *,
        system_category_id: str | None = None,
    ) -> OrgCategoryRule:
        if system_category_id:
            org_cat = self.ensure_org_category(org_id, system_category_id)
            data["category_id"] = org_cat.id

        data["org_id"] = org_id
        result = self._rule_repo.create(data)
        self._bump_version(org_id)
        return result

    def update_rule(
        self, org_id: str, rule_id: str, data: dict[str, Any]
    ) -> OrgCategoryRule:
        result = self._rule_repo.update(org_id, rule_id, data)
        self._bump_version(org_id)
        return result

    def delete_rule(self, org_id: str, rule_id: str) -> None:
        self._rule_repo.delete(org_id, rule_id)
        self._bump_version(org_id)

    def _bump_version(self, org_id: str) -> None:
        if self._bump:
            self._bump(org_id)
