"""Repository for org_term_recommendations table (org-scoped)."""

from __future__ import annotations

from typing import Any

from shared.db import SupabaseClientManager
from shared.models import OrgTermRecommendation

TABLE = "org_term_recommendations"


class OrgTermRecommendationRepository:
    def __init__(self, db: SupabaseClientManager) -> None:
        self._db = db

    def list_pending(self, org_id: str) -> list[OrgTermRecommendation]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("status", "pending")
            .order("occurrence_count", desc=True)
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def list_all(self, org_id: str) -> list[OrgTermRecommendation]:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .order("created_at", desc=True)
            .execute()
        )
        return [self._to_model(r) for r in (response.data or [])]

    def get_by_id(
        self, org_id: str, rec_id: str
    ) -> OrgTermRecommendation | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("id", rec_id)
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def find_existing(
        self,
        org_id: str,
        raw_label: str,
        section_type: str,
        recommendation_type: str = "field_mapping",
    ) -> OrgTermRecommendation | None:
        response = (
            self._db.client.table(TABLE)
            .select("*")
            .eq("org_id", org_id)
            .eq("raw_label", raw_label)
            .eq("section_type", section_type)
            .eq("recommendation_type", recommendation_type)
            .eq("status", "pending")
            .maybe_single()
            .execute()
        )
        if response is None or not response.data:
            return None
        return self._to_model(response.data)

    def create(self, data: dict[str, Any]) -> OrgTermRecommendation:
        response = self._db.client.table(TABLE).insert(data).execute()
        return self._to_model(response.data[0])

    def update(
        self, org_id: str, rec_id: str, data: dict[str, Any]
    ) -> OrgTermRecommendation:
        response = (
            self._db.client.table(TABLE)
            .update(data)
            .eq("org_id", org_id)
            .eq("id", rec_id)
            .execute()
        )
        return self._to_model(response.data[0])

    def increment_count(self, org_id: str, rec_id: str) -> None:
        """Increment occurrence_count by 1."""
        rec = self.get_by_id(org_id, rec_id)
        if rec:
            self._db.client.table(TABLE).update(
                {"occurrence_count": rec.occurrence_count + 1}
            ).eq("org_id", org_id).eq("id", rec_id).execute()

    @staticmethod
    def _to_model(row: dict[str, Any]) -> OrgTermRecommendation:
        return OrgTermRecommendation(
            id=row["id"],
            org_id=row["org_id"],
            raw_label=row["raw_label"],
            section_type=row["section_type"],
            vendor_name=row.get("vendor_name"),
            suggested_field_key=row.get("suggested_field_key"),
            occurrence_count=row.get("occurrence_count", 1),
            sample_invoice_id=row.get("sample_invoice_id"),
            status=row.get("status", "pending"),
            resolved_mapping_id=row.get("resolved_mapping_id"),
            source=row.get("source", "pipeline"),
            recommendation_type=row.get("recommendation_type", "field_mapping"),
            context=row.get("context") or {},
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )
