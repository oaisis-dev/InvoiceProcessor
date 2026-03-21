"""Business logic for system-level config CRUD (platform admin operations)."""

from __future__ import annotations

from typing import Any

from shared.models import (
    SystemCanonicalField,
    SystemCategory,
    SystemCategoryRule,
    SystemNormalizationSetting,
    SystemTermMapping,
)
from shared.repositories.system_canonical_field_repo import (
    SystemCanonicalFieldRepository,
)
from shared.repositories.system_category_repo import SystemCategoryRepository
from shared.repositories.system_category_rule_repo import SystemCategoryRuleRepository
from shared.repositories.system_normalization_settings_repo import (
    SystemNormalizationSettingsRepository,
)
from shared.repositories.system_term_mapping_repo import SystemTermMappingRepository


class SystemConfigService:
    """CRUD operations for all system-level configuration tables.

    Used by platform admin routes in backend-api.
    """

    def __init__(
        self,
        field_repo: SystemCanonicalFieldRepository,
        mapping_repo: SystemTermMappingRepository,
        category_repo: SystemCategoryRepository,
        rule_repo: SystemCategoryRuleRepository,
        settings_repo: SystemNormalizationSettingsRepository,
    ) -> None:
        self._field_repo = field_repo
        self._mapping_repo = mapping_repo
        self._cat_repo = category_repo
        self._rule_repo = rule_repo
        self._settings_repo = settings_repo

    # -- Fields --

    def list_fields(self) -> list[SystemCanonicalField]:
        return self._field_repo.list_active()

    def create_field(self, data: dict[str, Any]) -> SystemCanonicalField:
        return self._field_repo.create(data)

    def update_field(
        self, field_id: str, data: dict[str, Any]
    ) -> SystemCanonicalField:
        return self._field_repo.update(field_id, data)

    # -- Mappings --

    def list_mappings(self) -> list[SystemTermMapping]:
        return self._mapping_repo.list_active()

    def create_mapping(self, data: dict[str, Any]) -> SystemTermMapping:
        return self._mapping_repo.create(data)

    def update_mapping(
        self, mapping_id: str, data: dict[str, Any]
    ) -> SystemTermMapping:
        return self._mapping_repo.update(mapping_id, data)

    # -- Categories --

    def list_categories(self) -> list[SystemCategory]:
        return self._cat_repo.list_active()

    def create_category(self, data: dict[str, Any]) -> SystemCategory:
        return self._cat_repo.create(data)

    def update_category(
        self, category_id: str, data: dict[str, Any]
    ) -> SystemCategory:
        return self._cat_repo.update(category_id, data)

    # -- Category rules --

    def list_rules(self) -> list[SystemCategoryRule]:
        return self._rule_repo.list_active()

    def create_rule(self, data: dict[str, Any]) -> SystemCategoryRule:
        return self._rule_repo.create(data)

    def update_rule(
        self, rule_id: str, data: dict[str, Any]
    ) -> SystemCategoryRule:
        return self._rule_repo.update(rule_id, data)

    # -- Normalization settings --

    def list_settings(self) -> list[SystemNormalizationSetting]:
        return self._settings_repo.list_active()

    def create_setting(
        self, data: dict[str, Any]
    ) -> SystemNormalizationSetting:
        return self._settings_repo.create(data)

    def update_setting(
        self, setting_id: str, data: dict[str, Any]
    ) -> SystemNormalizationSetting:
        return self._settings_repo.update(setting_id, data)
