"""Business logic for org-level recommendations — list, approve, reject."""

from __future__ import annotations

from typing import Any

from shared.models import OrgCategoryRecommendation, OrgTermRecommendation
from shared.repositories.org_category_recommendation_repo import (
    OrgCategoryRecommendationRepository,
)
from shared.repositories.org_term_recommendation_repo import (
    OrgTermRecommendationRepository,
)


class OrgRecommendationService:
    def __init__(
        self,
        term_repo: OrgTermRecommendationRepository,
        category_repo: OrgCategoryRecommendationRepository,
    ) -> None:
        self._term_repo = term_repo
        self._cat_repo = category_repo

    # -- Term recommendations --

    def list_pending_terms(self, org_id: str) -> list[OrgTermRecommendation]:
        return self._term_repo.list_pending(org_id)

    def get_term(self, org_id: str, rec_id: str) -> OrgTermRecommendation | None:
        return self._term_repo.get_by_id(org_id, rec_id)

    def create_term_recommendation(
        self, org_id: str, data: dict[str, Any]
    ) -> OrgTermRecommendation:
        """Create or increment an existing term recommendation."""
        existing = self._term_repo.find_existing(
            org_id,
            data["raw_label"],
            data["section_type"],
            data.get("recommendation_type", "field_mapping"),
        )
        if existing:
            self._term_repo.increment_count(org_id, existing.id)
            if data.get("sample_invoice_id"):
                self._term_repo.update(
                    org_id,
                    existing.id,
                    {"sample_invoice_id": data["sample_invoice_id"]},
                )
            return existing
        data["org_id"] = org_id
        return self._term_repo.create(data)

    def resolve_term(
        self, org_id: str, rec_id: str, mapping_id: str
    ) -> OrgTermRecommendation:
        return self._term_repo.update(
            org_id,
            rec_id,
            {"status": "resolved", "resolved_mapping_id": mapping_id},
        )

    def dismiss_term(self, org_id: str, rec_id: str) -> OrgTermRecommendation:
        return self._term_repo.update(org_id, rec_id, {"status": "dismissed"})

    # -- Category recommendations --

    def list_pending_categories(
        self, org_id: str
    ) -> list[OrgCategoryRecommendation]:
        return self._cat_repo.list_pending(org_id)

    def get_category(
        self, org_id: str, rec_id: str
    ) -> OrgCategoryRecommendation | None:
        return self._cat_repo.get_by_id(org_id, rec_id)

    def create_category_recommendation(
        self, org_id: str, data: dict[str, Any]
    ) -> OrgCategoryRecommendation:
        """Create or increment an existing category recommendation."""
        existing = self._cat_repo.find_existing(org_id, data["raw_description"])
        if existing:
            self._cat_repo.increment_count(org_id, existing.id)
            if data.get("sample_invoice_id"):
                self._cat_repo.update(
                    org_id,
                    existing.id,
                    {"sample_invoice_id": data["sample_invoice_id"]},
                )
            return existing
        data["org_id"] = org_id
        return self._cat_repo.create(data)

    def resolve_category(
        self, org_id: str, rec_id: str, rule_id: str
    ) -> OrgCategoryRecommendation:
        return self._cat_repo.update(
            org_id,
            rec_id,
            {"status": "resolved", "resolved_rule_id": rule_id},
        )

    def dismiss_category(
        self, org_id: str, rec_id: str
    ) -> OrgCategoryRecommendation:
        return self._cat_repo.update(org_id, rec_id, {"status": "dismissed"})
