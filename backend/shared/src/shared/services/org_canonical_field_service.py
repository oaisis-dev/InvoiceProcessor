"""Business logic for org canonical fields — CRUD + lazy copy-on-reference."""

from __future__ import annotations

from typing import Any

from shared.models import OrgCanonicalField, SystemCanonicalField
from shared.repositories.org_canonical_field_repo import OrgCanonicalFieldRepository
from shared.repositories.system_canonical_field_repo import (
    SystemCanonicalFieldRepository,
)


class OrgCanonicalFieldService:
    def __init__(
        self,
        org_field_repo: OrgCanonicalFieldRepository,
        system_field_repo: SystemCanonicalFieldRepository,
        *,
        bump_config_version: Any = None,
    ) -> None:
        self._org_repo = org_field_repo
        self._sys_repo = system_field_repo
        self._bump = bump_config_version  # callable(org_id) -> None

    # -- Reads --

    def list_active(self, org_id: str) -> list[OrgCanonicalField]:
        return self._org_repo.list_active(org_id)

    def list_all(self, org_id: str) -> list[OrgCanonicalField]:
        return self._org_repo.list_all(org_id)

    def get_system_fields(self) -> list[SystemCanonicalField]:
        return self._sys_repo.list_active()

    # -- Lazy copy-on-reference --

    def ensure_org_field(
        self, org_id: str, system_field_id: str
    ) -> OrgCanonicalField:
        """Ensure an org-level copy exists for the given system field.

        If it already exists, return it. Otherwise, create a pointer row.
        """
        sys_field = self._sys_repo.get_by_id(system_field_id)
        if sys_field is None:
            raise ValueError(f"System field {system_field_id} not found")

        existing = self._org_repo.find_by_key(
            org_id, sys_field.section_type, sys_field.field_key
        )
        if existing:
            return existing

        return self._org_repo.create(
            {
                "org_id": org_id,
                "source_system_field_id": system_field_id,
                "section_type": sys_field.section_type,
                "field_key": sys_field.field_key,
                "display_name": sys_field.display_name,
                "value_type_id": sys_field.value_type_id,
                "type_metadata": sys_field.type_metadata,
                "is_required": sys_field.is_required,
                "show_in_review": sys_field.show_in_review,
                "show_in_export": sys_field.show_in_export,
                "sort_order": sys_field.sort_order,
            }
        )

    # -- Writes --

    def create_custom(self, org_id: str, data: dict[str, Any]) -> OrgCanonicalField:
        data["org_id"] = org_id
        result = self._org_repo.create(data)
        self._bump_version(org_id)
        return result

    def update(
        self, org_id: str, field_id: str, data: dict[str, Any]
    ) -> OrgCanonicalField:
        result = self._org_repo.update(org_id, field_id, data)
        self._bump_version(org_id)
        return result

    def deactivate(self, org_id: str, field_id: str) -> OrgCanonicalField:
        result = self._org_repo.update(org_id, field_id, {"is_active": False})
        self._bump_version(org_id)
        return result

    def delete(self, org_id: str, field_id: str) -> None:
        self._org_repo.delete(org_id, field_id)
        self._bump_version(org_id)

    # -- Internal --

    def _bump_version(self, org_id: str) -> None:
        if self._bump:
            self._bump(org_id)
