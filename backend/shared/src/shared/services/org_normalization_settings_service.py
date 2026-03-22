"""Business logic for org normalization settings (Tiers 2+3)."""

from __future__ import annotations

from typing import Any

from shared.models import OrgNormalizationSetting
from shared.repositories.org_normalization_settings_repo import (
    OrgNormalizationSettingsRepository,
)

# Settings that require rebuild when changed
REBUILD_KEYS = frozenset(
    {
        "currency_code",
        "date_input_format",
        "decimal_separator",
        "thousands_separator",
    }
)


class OrgNormalizationSettingsService:
    def __init__(
        self,
        settings_repo: OrgNormalizationSettingsRepository,
        *,
        bump_config_version: Any = None,
    ) -> None:
        self._repo = settings_repo
        self._bump = bump_config_version

    def list_org_defaults(self, org_id: str) -> list[OrgNormalizationSetting]:
        return self._repo.list_org_defaults(org_id)

    def list_vendor_overrides(
        self, org_id: str, vendor_name_pattern: str
    ) -> list[OrgNormalizationSetting]:
        return self._repo.list_vendor_overrides(org_id, vendor_name_pattern)

    def list_all(self, org_id: str) -> list[OrgNormalizationSetting]:
        return self._repo.list_all(org_id)

    def create(self, org_id: str, data: dict[str, Any]) -> OrgNormalizationSetting:
        data["org_id"] = org_id
        result = self._repo.create(data)
        if data.get("setting_key") in REBUILD_KEYS:
            self._bump_version(org_id)
        return result

    def update(
        self, org_id: str, setting_id: str, data: dict[str, Any]
    ) -> OrgNormalizationSetting:
        result = self._repo.update(org_id, setting_id, data)
        # Check if the changed setting triggers a rebuild
        setting = self._repo.get_by_id(org_id, setting_id)
        if setting and setting.setting_key in REBUILD_KEYS:
            self._bump_version(org_id)
        return result

    def delete(self, org_id: str, setting_id: str) -> None:
        setting = self._repo.get_by_id(org_id, setting_id)
        self._repo.delete(org_id, setting_id)
        if setting and setting.setting_key in REBUILD_KEYS:
            self._bump_version(org_id)

    def _bump_version(self, org_id: str) -> None:
        if self._bump:
            self._bump(org_id)
