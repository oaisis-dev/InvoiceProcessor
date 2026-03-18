"""Detects corrections made during invoice review and creates recommendations.

When a reviewer saves changes to an invoice, this service diffs the original
normalized values against the edits and creates org-level recommendations.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from shared.services.org_recommendation_service import OrgRecommendationService


@dataclass
class DetectedCorrection:
    correction_type: str  # "category", "field_mapping", "setting_hint"
    details: dict[str, Any] = field(default_factory=dict)


class CorrectionDetectionService:
    def __init__(
        self,
        recommendation_service: OrgRecommendationService,
    ) -> None:
        self._rec_svc = recommendation_service

    def detect_and_save(
        self,
        org_id: str,
        invoice_id: str,
        vendor_name: str | None,
        original: dict[str, Any],
        corrected: dict[str, Any],
    ) -> list[DetectedCorrection]:
        """Diff original vs corrected and create recommendations.

        Returns list of detected corrections for the caller to report.
        """
        corrections: list[DetectedCorrection] = []

        # Detect category corrections on line items
        orig_items = original.get("line_items", [])
        corr_items = corrected.get("line_items", [])
        for orig_item, corr_item in zip(orig_items, corr_items):
            old_cat = orig_item.get("category")
            new_cat = corr_item.get("category")
            if old_cat and new_cat and old_cat != new_cat:
                desc = corr_item.get("description", "")
                self._rec_svc.create_category_recommendation(
                    org_id,
                    {
                        "raw_description": desc,
                        "vendor_name": vendor_name,
                        "suggested_category_code": new_cat,
                        "sample_invoice_id": invoice_id,
                        "source": "reviewer_correction",
                        "context": {
                            "old_category": old_cat,
                            "new_category": new_cat,
                        },
                    },
                )
                corrections.append(
                    DetectedCorrection(
                        correction_type="category",
                        details={
                            "description": desc,
                            "old": old_cat,
                            "new": new_cat,
                        },
                    )
                )

        # Detect field mapping corrections
        orig_mappings = original.get("field_corrections", [])
        corr_mappings = corrected.get("field_corrections", [])
        for mapping in corr_mappings:
            if mapping not in orig_mappings:
                self._rec_svc.create_term_recommendation(
                    org_id,
                    {
                        "raw_label": mapping.get("raw_label", ""),
                        "section_type": mapping.get("section_type", "line_item"),
                        "vendor_name": vendor_name,
                        "suggested_field_key": mapping.get("new_field_key"),
                        "sample_invoice_id": invoice_id,
                        "source": "reviewer_correction",
                        "recommendation_type": "field_mapping",
                        "context": {
                            "old_field_key": mapping.get("old_field_key"),
                            "new_field_key": mapping.get("new_field_key"),
                        },
                    },
                )
                corrections.append(
                    DetectedCorrection(
                        correction_type="field_mapping",
                        details=mapping,
                    )
                )

        # Detect value corrections that imply setting hints
        value_hints = corrected.get("value_corrections", [])
        for hint in value_hints:
            self._rec_svc.create_term_recommendation(
                org_id,
                {
                    "raw_label": hint.get("field_key", ""),
                    "section_type": hint.get("section_type", "header"),
                    "vendor_name": vendor_name,
                    "suggested_field_key": hint.get("field_key"),
                    "sample_invoice_id": invoice_id,
                    "source": "reviewer_correction",
                    "recommendation_type": "setting_hint",
                    "context": {
                        "old_value": hint.get("old_value"),
                        "new_value": hint.get("new_value"),
                        "inferred_setting": hint.get("inferred_setting"),
                    },
                },
            )
            corrections.append(
                DetectedCorrection(
                    correction_type="setting_hint",
                    details=hint,
                )
            )

        return corrections
