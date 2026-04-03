"""Tests for NormalizeStep -- pipeline integration with mocked repos."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest
from shared.models import (
    InvoiceRecord,
    LineItem,
    OrgCanonicalField,
    OrgNormalizationSetting,
    OrgTermMapping,
)
from src.pipeline.steps.normalize import NormalizeStep


def _make_invoice(**overrides: object) -> InvoiceRecord:
    defaults = {
        "id": "inv-001",
        "org_id": "org-001",
        "status": "processing",
        "source": "web_upload",
        "original_filename": "test.pdf",
        "stored_path": "invoices/inv-001/test.pdf",
        "raw_extraction": {
            "header": {"invoice_number": "INV-100", "vendor_name": "Sysco"},
            "line_items": [
                {"description": "Fresh Shrimp", "qty": "10", "price": "$5.00"},
            ],
            "summary": {"total": "$50.00"},
        },
    }
    defaults.update(overrides)
    return InvoiceRecord(**defaults)  # type: ignore[arg-type]


def _make_line_item(**overrides: object) -> LineItem:
    defaults = {
        "id": "li-001",
        "invoice_id": "inv-001",
        "sort_order": 1,
        "description": "Fresh Shrimp",
    }
    defaults.update(overrides)
    return LineItem(**defaults)  # type: ignore[arg-type]


def _make_repos(
    fields=None,
    mappings=None,
    categories=None,
    rules=None,
    settings=None,
    line_items=None,
):
    invoice_repo = MagicMock()
    line_item_repo = MagicMock()
    field_repo = MagicMock()
    mapping_repo = MagicMock()
    category_repo = MagicMock()
    rule_repo = MagicMock()
    settings_repo = MagicMock()

    field_repo.list_active.return_value = fields or []
    mapping_repo.list_active.return_value = mappings or []
    category_repo.list_active.return_value = categories or []
    rule_repo.list_active.return_value = rules or []
    settings_repo.list_org_defaults.return_value = settings or []
    settings_repo.list_all_vendor_overrides.return_value = []
    line_item_repo.get_by_invoice_id.return_value = (
        line_items if line_items is not None else [_make_line_item()]
    )

    return (
        invoice_repo, line_item_repo,
        field_repo, mapping_repo, category_repo, rule_repo, settings_repo,
    )


class TestShouldRun:
    @pytest.mark.asyncio
    async def test_skips_when_no_raw_extraction(self):
        invoice = _make_invoice(raw_extraction={})
        repos = _make_repos()
        step = NormalizeStep(*repos)
        assert await step.should_run(invoice) is False

    @pytest.mark.asyncio
    async def test_skips_when_already_completed_and_current(self):
        invoice = _make_invoice(
            normalization_status="completed",
            normalized_with_config_version=5,
        )
        repos = _make_repos()
        # Org config version matches invoice version
        repos[6].get_org_config_version.return_value = 5
        step = NormalizeStep(*repos)
        assert await step.should_run(invoice) is False

    @pytest.mark.asyncio
    async def test_reruns_when_config_is_stale(self):
        invoice = _make_invoice(
            normalization_status="completed",
            normalized_with_config_version=3,
        )
        repos = _make_repos()
        # Org config version is ahead of invoice version
        repos[6].get_org_config_version.return_value = 5
        step = NormalizeStep(*repos)
        assert await step.should_run(invoice) is True

    @pytest.mark.asyncio
    async def test_reruns_when_config_version_is_null(self):
        """Invoices normalized before version stamping should re-run."""
        invoice = _make_invoice(
            normalization_status="completed",
            normalized_with_config_version=None,
        )
        repos = _make_repos()
        repos[6].get_org_config_version.return_value = 1
        step = NormalizeStep(*repos)
        assert await step.should_run(invoice) is True

    @pytest.mark.asyncio
    async def test_runs_when_pending(self):
        invoice = _make_invoice()
        repos = _make_repos()
        step = NormalizeStep(*repos)
        assert await step.should_run(invoice) is True


class TestExecute:
    @pytest.mark.asyncio
    async def test_normalizes_and_persists(self):
        """Basic flow: normalize, persist results, update line items."""
        fields = [
            OrgCanonicalField(
                id="f1", org_id="org-001", section_type="line_item",
                field_key="description", display_name="Description",
                value_type_id="vt-string",
            ),
        ]
        mappings = [
            OrgTermMapping(
                id="m1", org_id="org-001", canonical_field_id="f1",
                section_type="line_item", match_mode="exact",
                match_value="description",
            ),
        ]
        repos = _make_repos(fields=fields, mappings=mappings)
        invoice_repo = repos[0]
        line_item_repo = repos[1]
        settings_repo = repos[6]
        settings_repo.get_org_config_version.return_value = 7

        step = NormalizeStep(*repos)
        invoice = _make_invoice()
        result = await step.execute(invoice)

        # Invoice-level persistence called with config_version stamp
        invoice_repo.store_normalization_results.assert_called_once()
        call_kwargs = invoice_repo.store_normalization_results.call_args
        assert call_kwargs[1]["normalization_status"] == "completed"
        assert call_kwargs[1]["config_version"] == 7
        assert "normalized_document" in call_kwargs[1]

        # Line item update called
        line_item_repo.update_normalization.assert_called_once()

        # In-memory state updated
        assert result.normalization_status == "completed"
        assert result.normalized_document != {}

    @pytest.mark.asyncio
    async def test_handles_failure_gracefully(self):
        """If engine throws, set normalization_status=failed and continue."""
        repos = _make_repos()
        invoice_repo = repos[0]

        step = NormalizeStep(*repos)
        # Force a failure by giving a bad field_repo that raises
        repos[2].list_active.side_effect = RuntimeError("DB connection lost")

        invoice = _make_invoice()
        result = await step.execute(invoice)

        # Should NOT raise -- step is non-blocking
        assert result.normalization_status == "failed"
        invoice_repo.store_normalization_results.assert_called_once()
        call_kwargs = invoice_repo.store_normalization_results.call_args
        assert call_kwargs[1]["normalization_status"] == "failed"

    @pytest.mark.asyncio
    async def test_empty_config_still_works(self):
        """With no org config, unresolved labels are collected but no crash."""
        repos = _make_repos()
        step = NormalizeStep(*repos)
        invoice = _make_invoice()
        result = await step.execute(invoice)

        assert result.normalization_status == "completed"

    @pytest.mark.asyncio
    async def test_no_line_items_in_db(self):
        """If DB has no line items, skip line-item updates."""
        repos = _make_repos(line_items=[])
        line_item_repo = repos[1]

        step = NormalizeStep(*repos)
        invoice = _make_invoice()
        result = await step.execute(invoice)

        assert result.normalization_status == "completed"
        line_item_repo.update_normalization.assert_not_called()

    @pytest.mark.asyncio
    async def test_vendor_settings_loaded(self):
        """Vendor-specific settings (Tier 3) are loaded and filtered by vendor name."""
        repos = _make_repos()
        settings_repo = repos[6]
        settings_repo.list_all_vendor_overrides.return_value = [
            OrgNormalizationSetting(
                id="vs-1", org_id="org-001",
                setting_key="date_input_format", value="DD.MM.YYYY",
                vendor_name_pattern="Sysco%",
            ),
            OrgNormalizationSetting(
                id="vs-2", org_id="org-001",
                setting_key="currency_code", value="CAD",
                vendor_name_pattern="ACME%",
            ),
        ]

        step = NormalizeStep(*repos)
        invoice = _make_invoice(vendor_name="Sysco Portland")

        # Patch the engine to capture the OrgConfig passed to it
        with patch.object(step._engine, "normalize", wraps=step._engine.normalize) as mock_norm:
            await step.execute(invoice)
            org_config = mock_norm.call_args[0][1]  # 2nd positional arg

        # Only Sysco% should match "Sysco Portland"; ACME% should be excluded
        assert org_config.vendor_settings == {"date_input_format": "DD.MM.YYYY"}
        settings_repo.list_all_vendor_overrides.assert_called_once_with("org-001")
