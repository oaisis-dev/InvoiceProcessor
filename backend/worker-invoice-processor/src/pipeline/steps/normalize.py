"""Step 9: Deterministic normalization of extracted invoice data.

Reads raw_extraction and org config, runs NormalizationEngine, persists
normalized_document + promoted columns + line item normalization data.
Non-blocking: if normalization fails, invoice still reaches ready_for_review.

Phase 7: Also loads system config as runtime fallback for org-level gaps.
"""

from __future__ import annotations

from shared.models import InvoiceRecord
from shared.normalization.engine import NormalizationEngine
from shared.normalization.types import NormalizationResult, OrgConfig, SystemConfig
from shared.repositories.invoice_repo import InvoiceRepository
from shared.repositories.line_item_repo import LineItemRepository
from shared.repositories.org_canonical_field_repo import OrgCanonicalFieldRepository
from shared.repositories.org_category_repo import OrgCategoryRepository
from shared.repositories.org_category_rule_repo import OrgCategoryRuleRepository
from shared.repositories.org_normalization_settings_repo import (
    OrgNormalizationSettingsRepository,
)
from shared.repositories.org_term_mapping_repo import OrgTermMappingRepository
from shared.repositories.system_canonical_field_repo import SystemCanonicalFieldRepository
from shared.repositories.system_category_repo import SystemCategoryRepository
from shared.repositories.system_category_rule_repo import SystemCategoryRuleRepository
from shared.repositories.system_normalization_settings_repo import (
    SystemNormalizationSettingsRepository,
)
from shared.repositories.system_term_mapping_repo import SystemTermMappingRepository
from shared.services.org_recommendation_service import OrgRecommendationService

from src.utils.logging import get_logger

logger = get_logger(__name__)


class NormalizeStep:
    stage_name = "normalization"
    progress_weight = 5

    def __init__(
        self,
        invoice_repo: InvoiceRepository,
        line_item_repo: LineItemRepository,
        field_repo: OrgCanonicalFieldRepository,
        mapping_repo: OrgTermMappingRepository,
        category_repo: OrgCategoryRepository,
        rule_repo: OrgCategoryRuleRepository,
        settings_repo: OrgNormalizationSettingsRepository,
        # Recommendation service for surfacing unresolved labels/categories
        recommendation_service: OrgRecommendationService | None = None,
        # System repos for runtime fallback
        sys_field_repo: SystemCanonicalFieldRepository | None = None,
        sys_mapping_repo: SystemTermMappingRepository | None = None,
        sys_category_repo: SystemCategoryRepository | None = None,
        sys_rule_repo: SystemCategoryRuleRepository | None = None,
        sys_settings_repo: SystemNormalizationSettingsRepository | None = None,
    ) -> None:
        self._invoice_repo = invoice_repo
        self._line_item_repo = line_item_repo
        self._field_repo = field_repo
        self._mapping_repo = mapping_repo
        self._category_repo = category_repo
        self._rule_repo = rule_repo
        self._settings_repo = settings_repo
        self._recommendation_svc = recommendation_service
        self._sys_field_repo = sys_field_repo
        self._sys_mapping_repo = sys_mapping_repo
        self._sys_category_repo = sys_category_repo
        self._sys_rule_repo = sys_rule_repo
        self._sys_settings_repo = sys_settings_repo
        self._engine = NormalizationEngine()

    async def should_run(self, invoice: InvoiceRecord) -> bool:
        # Skip if no raw_extraction (old invoices pre-Phase 3)
        if not invoice.raw_extraction:
            return False
        # Skip if already completed and config version is current
        if invoice.normalization_status == "completed":
            return False
        return True

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord:
        try:
            org_config = self._load_org_config(invoice.org_id)
            system_config = self._load_system_config()

            result = self._engine.normalize(
                invoice.raw_extraction, org_config, system_config
            )

            # Persist invoice-level normalization results
            self._invoice_repo.store_normalization_results(
                invoice_id=invoice.id,
                normalized_document=result.normalized_document,
                normalization_status="completed",
                promoted_columns=result.promoted_columns,
            )

            # Persist per-line-item normalization data (including account mapping)
            existing_items = self._line_item_repo.get_by_invoice_id(invoice.id)
            for idx, norm_item in enumerate(result.line_items):
                if idx < len(existing_items):
                    account: int | None = None
                    sub_account: int | None = None
                    if norm_item.category:
                        account = norm_item.category.default_account
                        sub_account = norm_item.category.default_sub_account

                    self._line_item_repo.update_normalization(
                        line_item_id=existing_items[idx].id,
                        normalized_payload=norm_item.normalized_payload,
                        unresolved_labels=norm_item.unresolved_labels,
                        excluded_labels=norm_item.excluded_labels,
                        matched_mapping_ids=norm_item.matched_mapping_ids,
                        account=account,
                        sub_account=sub_account,
                    )

            # Create recommendations for unresolved labels and categories
            self._create_recommendations(invoice, result)

            # Update in-memory record
            invoice.normalized_document = result.normalized_document
            invoice.normalization_status = "completed"

            logger.info(
                "Normalization complete for invoice %s: %d line items, "
                "%d unresolved labels, %d unresolved categories",
                invoice.id,
                len(result.line_items),
                len(result.unresolved_labels),
                len(result.unresolved_categories),
            )

        except Exception:
            logger.exception(
                "Normalization failed for invoice %s — continuing pipeline",
                invoice.id,
            )
            self._invoice_repo.store_normalization_results(
                invoice_id=invoice.id,
                normalized_document={},
                normalization_status="failed",
            )
            invoice.normalization_status = "failed"

        return invoice

    def _load_org_config(self, org_id: str) -> OrgConfig:
        """Load all org-level normalization config for one invoice."""
        fields = self._field_repo.list_active(org_id)
        mappings = self._mapping_repo.list_active(org_id)
        categories = self._category_repo.list_active(org_id)
        rules = self._rule_repo.list_active(org_id)

        # Build settings dicts from setting rows
        org_settings_rows = self._settings_repo.list_org_defaults(org_id)
        org_settings = {r.setting_key: r.value for r in org_settings_rows}

        return OrgConfig(
            fields=fields,
            mappings=mappings,
            categories=categories,
            category_rules=rules,
            org_settings=org_settings,
        )

    def _create_recommendations(
        self, invoice: InvoiceRecord, result: NormalizationResult
    ) -> None:
        """Create org recommendations for unresolved labels and categories."""
        if not self._recommendation_svc:
            return

        vendor_name = invoice.vendor_name or ""

        # Unresolved labels → term recommendations
        for label in result.unresolved_labels:
            try:
                self._recommendation_svc.create_term_recommendation(
                    invoice.org_id,
                    {
                        "raw_label": label,
                        "section_type": "line_item",
                        "vendor_name_pattern": vendor_name,
                        "recommendation_type": "field_mapping",
                        "source": "pipeline",
                        "sample_invoice_id": invoice.id,
                    },
                )
            except Exception:
                logger.warning(
                    "Failed to create term recommendation for label %r on invoice %s",
                    label, invoice.id, exc_info=True,
                )

        # Unresolved categories → category recommendations
        for desc in result.unresolved_categories:
            try:
                self._recommendation_svc.create_category_recommendation(
                    invoice.org_id,
                    {
                        "raw_description": desc,
                        "vendor_name_pattern": vendor_name,
                        "source": "pipeline",
                        "sample_invoice_id": invoice.id,
                    },
                )
            except Exception:
                logger.warning(
                    "Failed to create category recommendation for %r on invoice %s",
                    desc, invoice.id, exc_info=True,
                )

        # Parse failures → term recommendations with type 'parse_failure'
        for failure in result.cast_failures:
            try:
                self._recommendation_svc.create_term_recommendation(
                    invoice.org_id,
                    {
                        "raw_label": failure.raw_value[:100] if failure.raw_value else "unknown",
                        "section_type": "line_item",
                        "vendor_name_pattern": vendor_name,
                        "recommendation_type": "parse_failure",
                        "source": "pipeline",
                        "sample_invoice_id": invoice.id,
                        "suggested_field_key": failure.error or failure.attempted_format,
                    },
                )
            except Exception:
                logger.warning(
                    "Failed to create parse failure recommendation on invoice %s",
                    invoice.id, exc_info=True,
                )

    def _load_system_config(self) -> SystemConfig | None:
        """Load system-level config for runtime fallback.

        Returns None if system repos are not configured (backward compat).
        """
        if not self._sys_field_repo:
            return None

        fields = self._sys_field_repo.list_active()
        mappings = self._sys_mapping_repo.list_active() if self._sys_mapping_repo else []
        categories = self._sys_category_repo.list_active() if self._sys_category_repo else []
        rules = self._sys_rule_repo.list_active() if self._sys_rule_repo else []

        system_settings: dict[str, str] = {}
        if self._sys_settings_repo:
            settings_rows = self._sys_settings_repo.list_active()
            system_settings = {r.setting_key: r.value for r in settings_rows}

        return SystemConfig(
            fields=fields,
            mappings=mappings,
            categories=categories,
            category_rules=rules,
            system_settings=system_settings,
        )
