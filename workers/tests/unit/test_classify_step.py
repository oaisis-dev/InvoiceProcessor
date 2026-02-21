from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest
from src.domain.enums import InvoiceStatus, Source
from src.domain.models import InvoiceRecord, LineItem
from src.pipeline.steps.classify import ClassifyStep


def _make_invoice(**overrides: object) -> InvoiceRecord:
    defaults = {
        "id": "inv-001",
        "org_id": "org-001",
        "status": InvoiceStatus.processing,
        "source": Source.web_upload,
        "original_filename": "test.pdf",
        "stored_path": "invoices/inv-001/test.pdf",
        "vendor_name": "Acme Corp",
    }
    defaults.update(overrides)
    return InvoiceRecord(**defaults)  # type: ignore[arg-type]


def _make_line_item(**overrides: object) -> LineItem:
    defaults = {
        "id": "li-001",
        "invoice_id": "inv-001",
        "sort_order": 1,
        "description": "Fresh Salmon",
        "item_code": "SKU-100",
        "extended_price": 50.00,
    }
    defaults.update(overrides)
    return LineItem(**defaults)  # type: ignore[arg-type]


def _make_deps(
    line_items: list[LineItem] | None = None,
    classification: dict[str, str] | None = None,
    has_classified: bool = False,
) -> tuple[AsyncMock, MagicMock, MagicMock]:
    classifier = AsyncMock()
    classifier.classify_items.return_value = classification or {"SKU-100": "COS-SEAFOOD"}

    line_item_repo = MagicMock()
    default_items = [_make_line_item()]
    line_item_repo.get_by_invoice_id.return_value = (
        line_items if line_items is not None else default_items
    )
    line_item_repo.has_classified_items.return_value = has_classified

    account_mapper = MagicMock()
    account_mapper.apply_mapping.side_effect = lambda items, org, vendor: items

    return classifier, line_item_repo, account_mapper


class TestClassifyStep:
    @pytest.mark.asyncio
    async def test_should_run_true_when_not_classified(self) -> None:
        classifier, line_item_repo, account_mapper = _make_deps()
        step = ClassifyStep(classifier, line_item_repo, account_mapper)
        invoice = _make_invoice()
        assert await step.should_run(invoice) is True

    @pytest.mark.asyncio
    async def test_should_run_false_when_already_classified(self) -> None:
        classifier, line_item_repo, account_mapper = _make_deps(has_classified=True)
        step = ClassifyStep(classifier, line_item_repo, account_mapper)
        invoice = _make_invoice()
        assert await step.should_run(invoice) is False

    @pytest.mark.asyncio
    async def test_classifies_and_persists(self) -> None:
        classifier, line_item_repo, account_mapper = _make_deps()
        step = ClassifyStep(classifier, line_item_repo, account_mapper)
        invoice = _make_invoice()

        await step.execute(invoice)

        classifier.classify_items.assert_called_once()
        line_item_repo.bulk_upsert.assert_called_once()
        args = line_item_repo.bulk_upsert.call_args
        items = args[0][1]
        assert items[0]["category"] == "COS-SEAFOOD"

    @pytest.mark.asyncio
    async def test_no_items_skips_classification(self) -> None:
        classifier, line_item_repo, account_mapper = _make_deps(line_items=[])
        step = ClassifyStep(classifier, line_item_repo, account_mapper)
        invoice = _make_invoice()

        result = await step.execute(invoice)

        classifier.classify_items.assert_not_called()
        line_item_repo.bulk_upsert.assert_not_called()
        assert result is invoice

    @pytest.mark.asyncio
    async def test_applies_account_mapping_when_vendor_present(self) -> None:
        classifier, line_item_repo, account_mapper = _make_deps()
        step = ClassifyStep(classifier, line_item_repo, account_mapper)
        invoice = _make_invoice(vendor_name="Acme Corp")

        await step.execute(invoice)

        account_mapper.apply_mapping.assert_called_once()
        call_args = account_mapper.apply_mapping.call_args
        assert call_args[0][1] == "org-001"
        assert call_args[0][2] == "Acme Corp"

    @pytest.mark.asyncio
    async def test_skips_mapping_when_no_vendor(self) -> None:
        classifier, line_item_repo, account_mapper = _make_deps()
        step = ClassifyStep(classifier, line_item_repo, account_mapper)
        invoice = _make_invoice(vendor_name=None)

        await step.execute(invoice)

        account_mapper.apply_mapping.assert_not_called()

    @pytest.mark.asyncio
    async def test_uses_fallback_item_code(self) -> None:
        """Items without item_code use ITEM-{sort_order} as fallback."""
        item = _make_line_item(item_code=None, sort_order=3)
        classification = {"ITEM-3": "COS-MEAT"}
        classifier, line_item_repo, account_mapper = _make_deps(
            line_items=[item], classification=classification,
        )
        step = ClassifyStep(classifier, line_item_repo, account_mapper)
        invoice = _make_invoice()

        await step.execute(invoice)

        items_for_llm = classifier.classify_items.call_args[0][0]
        assert items_for_llm[0]["item_code"] == "ITEM-3"

        persisted = line_item_repo.bulk_upsert.call_args[0][1]
        assert persisted[0]["category"] == "COS-MEAT"

    @pytest.mark.asyncio
    async def test_preserves_tax_amount(self) -> None:
        """tax_amount must survive the classify step's bulk_upsert."""
        item = _make_line_item(tax_amount=6.73)
        classifier, line_item_repo, account_mapper = _make_deps(line_items=[item])
        step = ClassifyStep(classifier, line_item_repo, account_mapper)
        invoice = _make_invoice()

        await step.execute(invoice)

        persisted = line_item_repo.bulk_upsert.call_args[0][1]
        assert persisted[0]["tax_amount"] == 6.73
