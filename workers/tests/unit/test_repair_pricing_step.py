from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest
from src.domain.enums import InvoiceStatus, Source
from src.domain.models import InvoiceRecord, LineItem
from src.pipeline.steps.repair_pricing import RepairPricingStep
from src.ports.llm import RepairResult


def _make_invoice(**overrides: object) -> InvoiceRecord:
    defaults = {
        "id": "inv-001",
        "org_id": "org-001",
        "status": InvoiceStatus.processing,
        "source": Source.web_upload,
        "original_filename": "test.pdf",
        "stored_path": "invoices/inv-001/test.pdf",
        "raw_text": "some raw ocr text",
        "total_amount": 100.00,
        "metadata": {
            "Invoice Information": {
                "number": "INV-123",
                "date": "2025-01-01",
                "total": "100.00",
            },
            "Vendor Information": {"name": "Test Vendor"},
            "recommendations": [
                {
                    "type": "price_shift",
                    "message": "Possible price-row misalignment",
                    "unpriced_sort_orders": [2],
                },
                {
                    "type": "total_mismatch",
                    "message": "Invoice total is $100.00 but computed ...",
                    "expected_total": 100.00,
                    "computed_total": 80.00,
                    "difference": 20.00,
                },
            ],
        },
    }
    defaults.update(overrides)
    return InvoiceRecord(**defaults)  # type: ignore[arg-type]


def _make_line_item(**overrides: object) -> LineItem:
    defaults = {
        "id": "li-001",
        "invoice_id": "inv-001",
        "sort_order": 1,
        "description": "Test Item",
        "extended_price": 10.00,
    }
    defaults.update(overrides)
    return LineItem(**defaults)  # type: ignore[arg-type]


def _make_deps(
    line_items: list[LineItem] | None = None,
    repaired_items: list[dict[str, object]] | None = None,
    post_repair_items: list[LineItem] | None = None,
) -> tuple[AsyncMock, MagicMock, MagicMock]:
    """Build mock extractor, invoice_repo, line_item_repo."""
    extractor = AsyncMock()
    extractor.repair_line_items.return_value = RepairResult(
        line_items=repaired_items or [], raw_response="[repair]"
    )

    invoice_repo = MagicMock()
    line_item_repo = MagicMock()

    # First call returns original items; second call (after bulk_upsert) returns
    # post-repair items (or the same if not specified).
    line_item_repo.get_by_invoice_id.side_effect = [
        line_items or [],
        post_repair_items or line_items or [],
    ]
    return extractor, invoice_repo, line_item_repo


class TestShouldRun:
    @pytest.mark.asyncio
    async def test_should_run_true_when_price_shift_detected(self) -> None:
        extractor, invoice_repo, line_item_repo = _make_deps()
        step = RepairPricingStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()
        assert await step.should_run(invoice) is True

    @pytest.mark.asyncio
    async def test_should_run_true_when_total_mismatch_detected(self) -> None:
        extractor, invoice_repo, line_item_repo = _make_deps()
        step = RepairPricingStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice(
            metadata={
                "recommendations": [
                    {"type": "total_mismatch", "message": "mismatch"},
                ],
            }
        )
        assert await step.should_run(invoice) is True

    @pytest.mark.asyncio
    async def test_should_run_false_when_no_recommendations(self) -> None:
        extractor, invoice_repo, line_item_repo = _make_deps()
        step = RepairPricingStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice(metadata={})
        assert await step.should_run(invoice) is False

    @pytest.mark.asyncio
    async def test_should_run_false_without_price_shift_or_total_mismatch(self) -> None:
        extractor, invoice_repo, line_item_repo = _make_deps()
        step = RepairPricingStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice(
            metadata={"recommendations": [{"type": "missing_field", "message": "x"}]}
        )
        assert await step.should_run(invoice) is False

    @pytest.mark.asyncio
    async def test_should_run_false_when_repair_already_attempted(self) -> None:
        extractor, invoice_repo, line_item_repo = _make_deps()
        step = RepairPricingStep(extractor, invoice_repo, line_item_repo)
        meta = _make_invoice().metadata.copy()
        meta["repair_attempted"] = True
        invoice = _make_invoice(metadata=meta)
        assert await step.should_run(invoice) is False


class TestExecute:
    @pytest.mark.asyncio
    async def test_execute_calls_repair_and_updates_items(self) -> None:
        """Repair returns corrected items → bulk_upsert is called."""
        original_items = [
            _make_line_item(
                id="li-1", sort_order=1,
                description="ASPARAGUS", quantity=1,
                unit_price=36.27, extended_price=36.27,
            ),
            _make_line_item(
                id="li-2", sort_order=2,
                description="ONION ICELESS",
                unit_price=None, extended_price=None,
            ),
            _make_line_item(
                id="li-3", sort_order=3,
                description="ORANGE 88 COUNT", quantity=1,
                unit_price=6.33, extended_price=6.33,
            ),
        ]
        repaired = [
            {
                "description": "ASPARAGUS",
                "quantity": 1,
                "unit_price": 36.27,
                "extended_price": 36.27,
            },
            {
                "description": "ONION ICELESS",
                "quantity": 1,
                "unit_price": 17.40,
                "extended_price": 17.40,
            },
            {
                "description": "ORANGE 88 COUNT",
                "quantity": 1,
                "unit_price": 46.33,
                "extended_price": 46.33,
            },
        ]
        # Post-repair items are the corrected versions
        post_repair = [
            _make_line_item(
                id="li-1", sort_order=1,
                description="ASPARAGUS", extended_price=36.27,
            ),
            _make_line_item(
                id="li-2", sort_order=2,
                description="ONION ICELESS", extended_price=17.40,
            ),
            _make_line_item(
                id="li-3", sort_order=3,
                description="ORANGE 88 COUNT", extended_price=46.33,
            ),
        ]

        extractor, invoice_repo, line_item_repo = _make_deps(
            line_items=original_items,
            repaired_items=repaired,
            post_repair_items=post_repair,
        )
        step = RepairPricingStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)

        # Verify LLM was called
        extractor.repair_line_items.assert_called_once()
        call_kwargs = extractor.repair_line_items.call_args
        assert call_kwargs[1]["invoice_total"] == 100.00
        assert len(call_kwargs[1]["current_items"]) == 3

        # Verify bulk_upsert was called with normalised items
        line_item_repo.bulk_upsert.assert_called_once()
        upsert_args = line_item_repo.bulk_upsert.call_args[0]
        assert upsert_args[0] == "inv-001"
        assert len(upsert_args[1]) == 3

        # Verify repair_attempted is set
        assert result.metadata["repair_attempted"] is True

    @pytest.mark.asyncio
    async def test_execute_removes_mismatch_when_fixed(self) -> None:
        """After repair, total matches → price_shift and total_mismatch removed."""
        original_items = [
            _make_line_item(
                id="li-1", sort_order=1,
                description="Item A", extended_price=50.00,
            ),
            _make_line_item(
                id="li-2", sort_order=2,
                description="Item B",
                unit_price=None, extended_price=None,
            ),
        ]
        repaired = [
            {"description": "Item A", "quantity": 1, "unit_price": 50.0, "extended_price": 50.0},
            {"description": "Item B", "quantity": 1, "unit_price": 50.0, "extended_price": 50.0},
        ]
        post_repair = [
            _make_line_item(id="li-1", sort_order=1, description="Item A", extended_price=50.00),
            _make_line_item(id="li-2", sort_order=2, description="Item B", extended_price=50.00),
        ]

        extractor, invoice_repo, line_item_repo = _make_deps(
            line_items=original_items,
            repaired_items=repaired,
            post_repair_items=post_repair,
        )
        step = RepairPricingStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)

        recs = result.metadata["recommendations"]
        assert not any(r["type"] == "price_shift" for r in recs)
        assert not any(r["type"] == "total_mismatch" for r in recs)
        invoice_repo.update_has_total_mismatch.assert_called_once_with("inv-001", False)

    @pytest.mark.asyncio
    async def test_execute_keeps_mismatch_when_not_fixed(self) -> None:
        """Repair didn't help → total_mismatch recommendation preserved."""
        original_items = [
            _make_line_item(
                id="li-1", sort_order=1,
                description="Item A", extended_price=50.00,
            ),
            _make_line_item(
                id="li-2", sort_order=2,
                description="Item B",
                unit_price=None, extended_price=None,
            ),
        ]
        # LLM returns same broken items
        repaired = [
            {"description": "Item A", "quantity": 1, "unit_price": 50.0, "extended_price": 50.0},
            {"description": "Item B", "quantity": 1, "unit_price": 10.0, "extended_price": 10.0},
        ]
        post_repair = [
            _make_line_item(id="li-1", sort_order=1, description="Item A", extended_price=50.00),
            _make_line_item(id="li-2", sort_order=2, description="Item B", extended_price=10.00),
        ]

        extractor, invoice_repo, line_item_repo = _make_deps(
            line_items=original_items,
            repaired_items=repaired,
            post_repair_items=post_repair,
        )
        step = RepairPricingStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)

        recs = result.metadata["recommendations"]
        mismatch = [r for r in recs if r["type"] == "total_mismatch"]
        assert len(mismatch) == 1
        invoice_repo.update_has_total_mismatch.assert_called_once_with("inv-001", True)

    @pytest.mark.asyncio
    async def test_execute_preserves_non_shift_recommendations(self) -> None:
        """Other recommendation types (missing_field etc.) are preserved after repair."""
        original_items = [
            _make_line_item(
                id="li-1", sort_order=1,
                description="Item A", extended_price=50.00,
            ),
        ]
        repaired = [
            {"description": "Item A", "quantity": 1, "unit_price": 50.0, "extended_price": 50.0},
        ]
        post_repair = [
            _make_line_item(id="li-1", sort_order=1, description="Item A", extended_price=50.00),
        ]

        extractor, invoice_repo, line_item_repo = _make_deps(
            line_items=original_items,
            repaired_items=repaired,
            post_repair_items=post_repair,
        )
        step = RepairPricingStep(extractor, invoice_repo, line_item_repo)

        meta = _make_invoice().metadata.copy()
        meta["recommendations"] = [
            {"type": "price_shift", "message": "shift", "unpriced_sort_orders": [2]},
            {
                "type": "total_mismatch",
                "message": "mismatch",
                "expected_total": 100,
                "computed_total": 50,
                "difference": 50,
            },
            {"type": "missing_field", "message": "Missing invoice field: due_date"},
        ]
        invoice = _make_invoice(metadata=meta, total_amount=50.00)

        result = await step.execute(invoice)

        recs = result.metadata["recommendations"]
        # price_shift should be removed, missing_field preserved
        assert not any(r["type"] == "price_shift" for r in recs)
        assert any(r["type"] == "missing_field" for r in recs)

    @pytest.mark.asyncio
    async def test_normalises_repaired_items(self) -> None:
        """Repaired items go through _normalise_line_item (e.g. price coercion)."""
        original_items = [
            _make_line_item(
                id="li-1", sort_order=1,
                description="Widget", extended_price=None,
                unit_price=None,
            ),
        ]
        # LLM returns price as string
        repaired = [
            {
                "description": "Widget",
                "quantity": 2,
                "unit_price": "$5.00",
                "extended_price": "$10.00",
            },
        ]
        post_repair = [
            _make_line_item(
                id="li-1", sort_order=1,
                description="Widget", extended_price=10.00,
            ),
        ]

        extractor, invoice_repo, line_item_repo = _make_deps(
            line_items=original_items,
            repaired_items=repaired,
            post_repair_items=post_repair,
        )
        step = RepairPricingStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=10.00)

        await step.execute(invoice)

        # Verify bulk_upsert received normalised float prices
        upsert_items = line_item_repo.bulk_upsert.call_args[0][1]
        assert upsert_items[0]["unit_price"] == 5.0
        assert upsert_items[0]["extended_price"] == 10.0

    @pytest.mark.asyncio
    async def test_execute_no_line_items_returns_early(self) -> None:
        """If no line items found in DB, step returns without calling LLM."""
        extractor, invoice_repo, line_item_repo = _make_deps(line_items=[])
        # Override side_effect since _make_deps sets two return values
        line_item_repo.get_by_invoice_id.side_effect = None
        line_item_repo.get_by_invoice_id.return_value = []

        step = RepairPricingStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        result = await step.execute(invoice)

        extractor.repair_line_items.assert_not_called()
        assert result is invoice
