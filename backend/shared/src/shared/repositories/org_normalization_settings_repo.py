"""Repository for org_normalization_settings table (org-scoped)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager
from shared.models import OrgNormalizationSetting

TABLE = "org_normalization_settings"


class OrgNormalizationSettingsRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_org_defaults(self, org_id: str) -> list[OrgNormalizationSetting]:
        """Return Tier 2 settings (vendor_name_pattern IS NULL)."""
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .is_("vendor_name_pattern", "null")
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def list_vendor_overrides(
        self, org_id: str, vendor_name_pattern: str
    ) -> list[OrgNormalizationSetting]:
        """Return Tier 3 settings for a specific vendor name pattern."""
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("vendor_name_pattern", vendor_name_pattern)
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def list_all_vendor_overrides(
        self, org_id: str
    ) -> list[OrgNormalizationSetting]:
        """Return all Tier 3 settings (vendor_name_pattern IS NOT NULL)."""
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .not_.is_("vendor_name_pattern", "null")
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def list_all(self, org_id: str) -> list[OrgNormalizationSetting]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def get_by_id(
        self, org_id: str, setting_id: str
    ) -> OrgNormalizationSetting | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("id", setting_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def find_by_scope(
        self,
        *,
        org_id: str,
        vendor_name_pattern: str | None,
        setting_key: str,
    ) -> OrgNormalizationSetting | None:
        """Find a single setting row matching the unique scope."""
        query = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("setting_key", setting_key)
        )
        if vendor_name_pattern is None:
            query = query.is_("vendor_name_pattern", "null")
        else:
            query = query.eq("vendor_name_pattern", vendor_name_pattern)
        response = query.limit(1).execute()
        rows = response.data or []
        if not rows:
            return None
        return self._to_model(rows[0])

    def upsert(self, data: dict[str, Any]) -> OrgNormalizationSetting:
        response = (
            self._db.client.table(TABLE)
            .upsert(data, on_conflict="org_id,vendor_name_pattern,setting_key")
            .execute()
        )
        return self._to_model(response.data[0])

    def create(self, data: dict[str, Any]) -> OrgNormalizationSetting:
        response = self._db.client.table(TABLE).insert(data).execute()
        return self._to_model(response.data[0])

    def update(
        self, org_id: str, setting_id: str, data: dict[str, Any]
    ) -> OrgNormalizationSetting:
        response = (
            self._db.client.table(TABLE)
            .update(data)
            .eq("org_id", org_id)
            .eq("id", setting_id)
            .execute()
        )
        return self._to_model(response.data[0])

    def delete(self, org_id: str, setting_id: str) -> None:
        self._db.client.table(TABLE).delete().eq("org_id", org_id).eq(
            "id", setting_id
        ).execute()

    def get_org_config_version(self, org_id: str) -> int:
        """Return the current normalization_config_version for an org."""
        response = (
            self._db.client.table("organizations")
            .select("normalization_config_version")
            .eq("id", org_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return 0
        return int(response.data.get("normalization_config_version") or 0)

    @staticmethod
    def _to_model(row: dict[str, Any]) -> OrgNormalizationSetting:
        return OrgNormalizationSetting(
            id=row["id"],
            org_id=row["org_id"],
            setting_key=row["setting_key"],
            value=row["value"],
            vendor_name_pattern=row.get("vendor_name_pattern"),
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )
