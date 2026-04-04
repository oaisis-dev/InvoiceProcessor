"""Step 9: Deterministic normalization of extracted invoice data.

Reads raw_extraction and org config, runs NormalizationEngine, persists
normalized_document + promoted columns + line item normalization data.
Non-blocking: if normalization fails, invoice still reaches ready_for_review.

Phase 7: Also loads system config as runtime fallback for org-level gaps.
"""

from __future__ import annotations

import time

from shared.models import InvoiceRecord
from shared.normalization._utils import vendor_matches
from shared.normalization.engine import NormalizationEngine
from shared.normalization.types import NormalizationResult, OrgConfig, SystemConfig
from shared.repositories.format_options_repo import FormatOptionsRepository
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

# System config is shared across all orgs and rarely changes (platform admin only).
# Cache it in-memory with a TTL to avoid 5 DB queries per invoice.
_SYSTEM_CONFIG_CACHE_TTL = 300.0  # 5 minutes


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
        format_options_repo: FormatOptionsRepository | None = None,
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
        self._format_options_repo = format_options_repo
        self._engine = NormalizationEngine()
        self._system_config_cache: SystemConfig | None = None
        self._system_config_loaded_at: float = 0.0
        self._system_defaults_cache: dict[str, str] | None = None

    async def should_run(self, invoice: InvoiceRecord) -> bool:
        # Skip if no raw_extraction (old invoices pre-Phase 3)
        if not invoice.raw_extraction:
            return False
        # Re-run if config has changed since last normalization
        if invoice.normalization_status == "completed":
            org_version = self._settings_repo.get_org_config_version(invoice.org_id)
            invoice_version = invoice.normalized_with_config_version or 0
            if invoice_version < org_version:
                logger.info(
                    "Invoice %s is stale (config v%d < org v%d) — re-normalizing",
                    invoice.id, invoice_version, org_version,
                )
                return True
            return False
        return True

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord:
        try:
            org_config = self._load_org_config(invoice.org_id, invoice.vendor_name)
            system_config = self._load_system_config()
            config_version = self._settings_repo.get_org_config_version(
                invoice.org_id
            )

            # Load system defaults from format_options (cached after first load)
            if self._system_defaults_cache is None and self._format_options_repo:
                self._system_defaults_cache = self._format_options_repo.get_defaults()

            result = self._engine.normalize(
                invoice.raw_extraction,
                org_config,
                system_config,
                detected_settings=invoice.detected_settings or None,
                system_defaults=self._system_defaults_cache,
            )

            # Persist invoice-level normalization results
            self._invoice_repo.store_normalization_results(
                invoice_id=invoice.id,
                normalized_document=result.normalized_document,
                normalization_status="completed",
                config_version=config_version,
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

    def _load_org_config(
        self, org_id: str, vendor_name: str | None = None
    ) -> OrgConfig:
        """Load all org-level normalization config for one invoice."""
        fields = self._field_repo.list_active(org_id)
        mappings = self._mapping_repo.list_active(org_id)
        categories = self._category_repo.list_active(org_id)
        rules = self._rule_repo.list_active(org_id)

        # Build settings dicts from setting rows (Tier 2: org defaults)
        org_settings_rows = self._settings_repo.list_org_defaults(org_id)
        org_settings = {r.setting_key: r.value for r in org_settings_rows}

        # Build vendor-specific settings (Tier 3: vendor overrides)
        vendor_settings: dict[str, str] = {}
        if vendor_name:
            vendor_rows = self._settings_repo.list_all_vendor_overrides(org_id)
            for row in vendor_rows:
                if row.vendor_name_pattern and vendor_matches(
                    vendor_name, row.vendor_name_pattern
                ):
                    vendor_settings[row.setting_key] = row.value

        return OrgConfig(
            fields=fields,
            mappings=mappings,
            categories=categories,
            category_rules=rules,
            org_settings=org_settings,
            vendor_settings=vendor_settings,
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
        Uses an in-memory TTL cache since system config rarely changes.
        """
        if not self._sys_field_repo:
            return None

        now = time.monotonic()
        if (
            self._system_config_cache is not None
            and (now - self._system_config_loaded_at) < _SYSTEM_CONFIG_CACHE_TTL
        ):
            return self._system_config_cache

        fields = self._sys_field_repo.list_active()
        mappings = self._sys_mapping_repo.list_active() if self._sys_mapping_repo else []
        categories = self._sys_category_repo.list_active() if self._sys_category_repo else []
        rules = self._sys_rule_repo.list_active() if self._sys_rule_repo else []

        system_settings: dict[str, str] = {}
        if self._sys_settings_repo:
            settings_rows = self._sys_settings_repo.list_active()
            system_settings = {r.setting_key: r.value for r in settings_rows}

        config = SystemConfig(
            fields=fields,
            mappings=mappings,
            categories=categories,
            category_rules=rules,
            system_settings=system_settings,
        )
        self._system_config_cache = config
        self._system_config_loaded_at = now
        return config
