"""Repository for system_normalization_settings table (system, no org scope)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager
from shared.models import SystemNormalizationSetting

TABLE = "system_normalization_settings"


class SystemNormalizationSettingsRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_active(self) -> list[SystemNormalizationSetting]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("is_active", True)
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def match_vendor(self, vendor_name: str) -> list[SystemNormalizationSetting]:
        """Return settings whose vendor_name_pattern matches the given vendor name.

        Uses ILIKE for pattern matching (vendor_name_pattern may contain %).
        """
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("is_active", True)
            .execute()
        )
        results: list[SystemNormalizationSetting] = []
        for row in response.data or []:
            pattern = row.get("vendor_name_pattern", "")
            if _ilike_match(vendor_name, pattern):
                results.append(self._to_model(row))
        return results

    def create(self, data: dict[str, Any]) -> SystemNormalizationSetting:
        response = self._db.client.table(TABLE).insert(data).execute()
        return self._to_model(response.data[0])

    def update(
        self, setting_id: str, data: dict[str, Any]
    ) -> SystemNormalizationSetting:
        response = (
            self._db.client.table(TABLE).update(data).eq("id", setting_id).execute()
        )
        return self._to_model(response.data[0])

    @staticmethod
    def _to_model(row: dict[str, Any]) -> SystemNormalizationSetting:
        return SystemNormalizationSetting(
            id=row["id"],
            vendor_name_pattern=row["vendor_name_pattern"],
            setting_key=row["setting_key"],
            value=row["value"],
            promoted_by=row.get("promoted_by"),
            promoted_from_signal=row.get("promoted_from_signal"),
            is_active=row.get("is_active", True),
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )


def _ilike_match(value: str, pattern: str) -> bool:
    """Simple ILIKE-style matching: % is wildcard, case-insensitive."""
    import re as _re

    regex = "^" + _re.escape(pattern).replace(r"\%", ".*") + "$"
    return bool(_re.match(regex, value, _re.IGNORECASE))
