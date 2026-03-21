"""Business logic for system-level recommendations.

Creates system recommendations from org-level actions. Used by both
backend-api (on org admin approve) and workers (on auto-discovery).
"""

from __future__ import annotations

from shared.models import SystemCategoryRecommendation, SystemTermRecommendation
from shared.repositories.system_category_recommendation_repo import (
    SystemCategoryRecommendationRepository,
)
from shared.repositories.system_term_recommendation_repo import (
    SystemTermRecommendationRepository,
)


class SystemRecommendationService:
    def __init__(
        self,
        term_repo: SystemTermRecommendationRepository,
        category_repo: SystemCategoryRecommendationRepository,
    ) -> None:
        self._term_repo = term_repo
        self._cat_repo = category_repo

    # -- Called when org admin approves or creates a mapping --

    def on_org_term_mapping_created(
        self,
        raw_label: str,
        section_type: str,
        suggested_field_key: str,
        vendor_name_pattern: str | None = None,
    ) -> SystemTermRecommendation:
        """Create or increment a system-level term recommendation."""
        existing = self._term_repo.find_existing(raw_label, section_type)
        if existing:
            self._term_repo.update(
                existing.id,
                {
                    "org_count": existing.org_count + 1,
                    "total_occurrences": existing.total_occurrences + 1,
                },
            )
            return existing

        return self._term_repo.create(
            {
                "raw_label": raw_label,
                "section_type": section_type,
                "vendor_name_pattern": vendor_name_pattern,
                "suggested_field_key": suggested_field_key,
            }
        )

    def on_org_category_rule_created(
        self,
        raw_description: str,
        suggested_category_code: str,
        vendor_name_pattern: str | None = None,
    ) -> SystemCategoryRecommendation:
        """Create or increment a system-level category recommendation."""
        existing = self._cat_repo.find_existing(raw_description)
        if existing:
            self._cat_repo.update(
                existing.id,
                {
                    "org_count": existing.org_count + 1,
                    "total_occurrences": existing.total_occurrences + 1,
                },
            )
            return existing

        return self._cat_repo.create(
            {
                "raw_description": raw_description,
                "vendor_name_pattern": vendor_name_pattern,
                "suggested_category_code": suggested_category_code,
            }
        )

    # -- Platform admin actions --

    def list_pending_terms(self) -> list[SystemTermRecommendation]:
        return self._term_repo.list_pending()

    def list_pending_categories(self) -> list[SystemCategoryRecommendation]:
        return self._cat_repo.list_pending()

    def promote_term(
        self, rec_id: str, promoted_to_id: str, reviewed_by: str
    ) -> SystemTermRecommendation:
        return self._term_repo.update(
            rec_id,
            {
                "status": "promoted",
                "promoted_to_id": promoted_to_id,
                "reviewed_by": reviewed_by,
            },
        )

    def dismiss_term(
        self, rec_id: str, reviewed_by: str
    ) -> SystemTermRecommendation:
        return self._term_repo.update(
            rec_id,
            {"status": "dismissed", "reviewed_by": reviewed_by},
        )

    def promote_category(
        self, rec_id: str, promoted_to_id: str, reviewed_by: str
    ) -> SystemCategoryRecommendation:
        return self._cat_repo.update(
            rec_id,
            {
                "status": "promoted",
                "promoted_to_id": promoted_to_id,
                "reviewed_by": reviewed_by,
            },
        )

    def dismiss_category(
        self, rec_id: str, reviewed_by: str
    ) -> SystemCategoryRecommendation:
        return self._cat_repo.update(
            rec_id,
            {"status": "dismissed", "reviewed_by": reviewed_by},
        )
