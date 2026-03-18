"""Business logic for org term mappings — CRUD + config version bump."""

from __future__ import annotations

from typing import Any

from shared.models import OrgTermMapping
from shared.repositories.org_term_mapping_repo import OrgTermMappingRepository
from shared.services.org_canonical_field_service import OrgCanonicalFieldService


class OrgTermMappingService:
    def __init__(
        self,
        mapping_repo: OrgTermMappingRepository,
        field_service: OrgCanonicalFieldService,
        *,
        bump_config_version: Any = None,
    ) -> None:
        self._repo = mapping_repo
        self._field_svc = field_service
        self._bump = bump_config_version

    def list_active(self, org_id: str) -> list[OrgTermMapping]:
        return self._repo.list_active(org_id)

    def list_all(self, org_id: str) -> list[OrgTermMapping]:
        return self._repo.list_all(org_id)

    def get(self, org_id: str, mapping_id: str) -> OrgTermMapping | None:
        return self._repo.get_by_id(org_id, mapping_id)

    def create(
        self,
        org_id: str,
        data: dict[str, Any],
        *,
        system_field_id: str | None = None,
    ) -> OrgTermMapping:
        """Create a new mapping.

        If the target canonical_field_id is a system field, use system_field_id
        to trigger lazy copy-on-reference before creating the mapping.
        """
        if system_field_id:
            org_field = self._field_svc.ensure_org_field(org_id, system_field_id)
            data["canonical_field_id"] = org_field.id

        data["org_id"] = org_id
        result = self._repo.create(data)
        self._bump_version(org_id)
        return result

    def update(
        self, org_id: str, mapping_id: str, data: dict[str, Any]
    ) -> OrgTermMapping:
        result = self._repo.update(org_id, mapping_id, data)
        self._bump_version(org_id)
        return result

    def delete(self, org_id: str, mapping_id: str) -> None:
        self._repo.delete(org_id, mapping_id)
        self._bump_version(org_id)

    def _bump_version(self, org_id: str) -> None:
        if self._bump:
            self._bump(org_id)
