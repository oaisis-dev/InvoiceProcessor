"""End-to-end tests for NormalizationEngine with realistic invoice JSON."""

from dataclasses import dataclass, field

from shared.normalization.engine import NormalizationEngine
from shared.normalization.types import OrgConfig


@dataclass
class FakeField:
    id: str
    field_key: str
    section_type: str = "line_item"
    type_metadata: dict = field(default_factory=dict)
    is_active: bool = True


@dataclass
class FakeMapping:
    id: str
    canonical_field_id: str = ""
    section_type: str = "line_item"
    match_mode: str = "exact"
    match_value: str = ""
    vendor_name_pattern: str | None = None
    priority: int = 0
    is_active: bool = True
    is_ignored: bool = False
    cast_options: dict | None = None


@dataclass
class FakeCategory:
    id: str
    code: str
    display_name: str = ""


@dataclass
class FakeRule:
    id: str
    category_id: str
    match_mode: str = "contains"
    match_source: str = "description"
    match_value: str = ""
    vendor_name_pattern: str | None = None
    priority: int = 0
    is_active: bool = True


class TestEndToEnd:
    """Full pipeline: raw extraction -> normalized document + promoted columns."""

    def _build_org_config(self, fields=None, mappings=None, categories=None,
                          category_rules=None, org_settings=None,
                          vendor_settings=None):
        return OrgConfig(
            fields=fields or [],
            mappings=mappings or [],
            categories=categories or [],
            category_rules=category_rules or [],
            org_settings=org_settings or {},
            vendor_settings=vendor_settings or {},
        )

    def test_basic_invoice_normalization(self):
        fields = [
            FakeField(id="f1", field_key="invoice_number", section_type="header"),
            FakeField(id="f2", field_key="invoice_date", section_type="header",
                      type_metadata={"base_kind": "date"}),
            FakeField(id="f3", field_key="vendor_name", section_type="header"),
            FakeField(id="f4", field_key="description"),
            FakeField(id="f5", field_key="quantity",
                      type_metadata={"base_kind": "numeric"}),
            FakeField(id="f6", field_key="unit_price",
                      type_metadata={"base_kind": "numeric",
                                     "parse_hint": {"strip_symbols": True}}),
            FakeField(id="f7", field_key="amount",
                      type_metadata={"base_kind": "numeric",
                                     "parse_hint": {"strip_symbols": True}}),
            FakeField(id="f8", field_key="total_amount", section_type="summary",
                      type_metadata={"base_kind": "numeric",
                                     "parse_hint": {"strip_symbols": True}}),
        ]
        mappings = [
            FakeMapping(id="m1", canonical_field_id="f5", match_value="qty"),
            FakeMapping(id="m2", canonical_field_id="f6", match_value="price"),
            FakeMapping(id="m3", canonical_field_id="f4", match_value="description"),
            FakeMapping(id="m4", canonical_field_id="f7", match_value="amount"),
            FakeMapping(id="m5", canonical_field_id="f1",
                        section_type="header", match_value="invoice_number"),
            FakeMapping(id="m6", canonical_field_id="f2",
                        section_type="header", match_value="invoice_date"),
            FakeMapping(id="m7", canonical_field_id="f3",
                        section_type="header", match_value="vendor_name"),
            FakeMapping(id="m8", canonical_field_id="f8",
                        section_type="summary", match_value="total_amount"),
        ]
        categories = [FakeCategory(id="c1", code="COS-SEAFOOD")]
        rules = [FakeRule(id="r1", category_id="c1", match_value="shrimp")]

        raw_extraction = {
            "header": {
                "invoice_number": "INV-2026-001",
                "invoice_date": "03/15/2026",
                "vendor_name": "Fresh Direct",
            },
            "line_items": [
                {
                    "description": "Fresh Gulf Shrimp 16/20",
                    "qty": "10",
                    "price": "$12.50",
                    "amount": "$125.00",
                },
            ],
            "summary": {
                "total_amount": "$125.00",
            },
        }

        config = self._build_org_config(
            fields=fields, mappings=mappings,
            categories=categories, category_rules=rules,
        )
        engine = NormalizationEngine()
        result = engine.normalize(raw_extraction, config)

        # Header normalized
        assert result.normalized_document["header"]["invoice_number"] == "INV-2026-001"
        assert result.normalized_document["header"]["invoice_date"] == "2026-03-15"

        # Line item normalized
        item = result.normalized_document["line_items"][0]
        assert item["description"] == "Fresh Gulf Shrimp 16/20"
        assert item["quantity"] == 10.0
        assert item["unit_price"] == 12.50
        assert item["amount"] == 125.0
        assert item["category"] == "COS-SEAFOOD"

        # Promoted columns
        assert result.promoted_columns["invoice_number"] == "INV-2026-001"
        assert result.promoted_columns["total_amount"] == 125.0

        # Category matched
        assert result.line_items[0].category.status == "matched"
        assert result.line_items[0].category.category_code == "COS-SEAFOOD"

        # No unresolved
        assert result.unresolved_labels == []
        assert result.unresolved_categories == []
        assert result.cast_failures == []

    def test_unresolved_labels_collected(self):
        fields = [FakeField(id="f1", field_key="description")]
        mappings = [
            FakeMapping(id="m1", canonical_field_id="f1", match_value="description"),
        ]
        raw_extraction = {
            "line_items": [
                {"description": "Beef Patties", "some_weird_field": "unknown"},
            ],
        }
        config = self._build_org_config(fields=fields, mappings=mappings)
        engine = NormalizationEngine()
        result = engine.normalize(raw_extraction, config)

        assert "some_weird_field" in result.unresolved_labels
        assert result.normalized_document["line_items"][0]["some_weird_field"] == "unknown"

    def test_cast_failure_preserves_raw(self):
        fields = [
            FakeField(id="f1", field_key="quantity",
                      type_metadata={"base_kind": "numeric"}),
        ]
        mappings = [
            FakeMapping(id="m1", canonical_field_id="f1", match_value="quantity"),
        ]
        raw_extraction = {
            "line_items": [{"quantity": "not-a-number"}],
        }
        config = self._build_org_config(fields=fields, mappings=mappings)
        engine = NormalizationEngine()
        result = engine.normalize(raw_extraction, config)

        assert len(result.cast_failures) == 1
        assert result.cast_failures[0].raw_value == "not-a-number"
        assert result.normalized_document["line_items"][0]["quantity"] == "not-a-number"

    def test_excluded_labels_dropped(self):
        fields = [FakeField(id="f1", field_key="description")]
        mappings = [
            FakeMapping(id="m1", canonical_field_id="f1", match_value="description"),
            FakeMapping(id="m2", canonical_field_id="",
                        match_value="internal_id", is_ignored=True),
        ]
        raw_extraction = {
            "line_items": [
                {"description": "Paper Towels", "internal_id": "ABC123"},
            ],
        }
        config = self._build_org_config(fields=fields, mappings=mappings)
        engine = NormalizationEngine()
        result = engine.normalize(raw_extraction, config)

        item = result.normalized_document["line_items"][0]
        assert "internal_id" not in item
        assert result.line_items[0].excluded_labels == ["internal_id"]

    def test_unresolved_category_tracked(self):
        fields = [FakeField(id="f1", field_key="description")]
        mappings = [
            FakeMapping(id="m1", canonical_field_id="f1", match_value="description"),
        ]
        categories = [FakeCategory(id="c1", code="COS-FOOD")]
        rules = [FakeRule(id="r1", category_id="c1", match_value="chicken")]

        raw_extraction = {
            "line_items": [{"description": "Paper Towels"}],
        }
        config = self._build_org_config(
            fields=fields, mappings=mappings,
            categories=categories, category_rules=rules,
        )
        engine = NormalizationEngine()
        result = engine.normalize(raw_extraction, config)

        assert result.unresolved_categories == ["Paper Towels"]
        assert result.line_items[0].category.status == "unresolved"

    def test_vendor_name_extracted_from_header(self):
        fields = [
            FakeField(id="f1", field_key="vendor_name", section_type="header"),
            FakeField(id="f2", field_key="description"),
        ]
        mappings = [
            FakeMapping(id="m1", canonical_field_id="f1",
                        section_type="header", match_value="vendor_name"),
            FakeMapping(id="m2", canonical_field_id="f2",
                        match_value="description"),
        ]
        categories = [FakeCategory(id="c1", code="COS-PRODUCE")]
        rules = [
            FakeRule(id="r1", category_id="c1", match_value="tomato",
                     vendor_name_pattern="Fresh%"),
        ]

        raw_extraction = {
            "header": {"vendor_name": "Fresh Direct"},
            "line_items": [{"description": "Roma Tomato"}],
        }
        config = self._build_org_config(
            fields=fields, mappings=mappings,
            categories=categories, category_rules=rules,
        )
        engine = NormalizationEngine()
        result = engine.normalize(raw_extraction, config)

        assert result.line_items[0].category.status == "matched"
        assert result.line_items[0].category.category_code == "COS-PRODUCE"

    def test_vendor_settings_override(self):
        """Tier 3 vendor settings override Tier 2 org defaults."""
        fields = [
            FakeField(id="f1", field_key="invoice_date", section_type="header",
                      type_metadata={"base_kind": "date"}),
        ]
        mappings = [
            FakeMapping(id="m1", canonical_field_id="f1",
                        section_type="header", match_value="invoice_date"),
        ]
        raw_extraction = {
            "header": {"invoice_date": "15.03.2026"},
        }
        config = self._build_org_config(
            fields=fields, mappings=mappings,
            vendor_settings={"date_input_format": "DD.MM.YYYY"},
        )
        engine = NormalizationEngine()
        result = engine.normalize(raw_extraction, config)

        assert result.normalized_document["header"]["invoice_date"] == "2026-03-15"

    def test_empty_extraction(self):
        config = self._build_org_config()
        engine = NormalizationEngine()
        result = engine.normalize({}, config)

        assert result.normalized_document["line_items"] == []
        assert result.promoted_columns == {}
        assert result.unresolved_labels == []

    def test_non_dict_line_items_skipped(self):
        fields = [FakeField(id="f1", field_key="description")]
        mappings = [
            FakeMapping(id="m1", canonical_field_id="f1", match_value="description"),
        ]
        raw_extraction = {
            "line_items": [
                {"description": "Valid Item"},
                "not a dict",
                42,
                None,
            ],
        }
        config = self._build_org_config(fields=fields, mappings=mappings)
        engine = NormalizationEngine()
        result = engine.normalize(raw_extraction, config)

        assert len(result.normalized_document["line_items"]) == 1
        assert len(result.line_items) == 1

    def test_multiple_line_items_with_categories(self):
        fields = [
            FakeField(id="f1", field_key="description"),
            FakeField(id="f2", field_key="quantity",
                      type_metadata={"base_kind": "numeric"}),
        ]
        mappings = [
            FakeMapping(id="m1", canonical_field_id="f1", match_value="description"),
            FakeMapping(id="m2", canonical_field_id="f2", match_value="qty"),
        ]
        categories = [
            FakeCategory(id="c1", code="COS-SEAFOOD"),
            FakeCategory(id="c2", code="COS-BEVERAGE"),
        ]
        rules = [
            FakeRule(id="r1", category_id="c1", match_value="shrimp"),
            FakeRule(id="r2", category_id="c2", match_value="beer"),
        ]

        raw_extraction = {
            "line_items": [
                {"description": "Fresh Shrimp", "qty": "5"},
                {"description": "Craft Beer 6pk", "qty": "10"},
                {"description": "Paper Towels", "qty": "2"},
            ],
        }
        config = self._build_org_config(
            fields=fields, mappings=mappings,
            categories=categories, category_rules=rules,
        )
        engine = NormalizationEngine()
        result = engine.normalize(raw_extraction, config)

        assert len(result.line_items) == 3
        assert result.line_items[0].category.category_code == "COS-SEAFOOD"
        assert result.line_items[1].category.category_code == "COS-BEVERAGE"
        assert result.line_items[2].category.status == "unresolved"
        assert result.unresolved_categories == ["Paper Towels"]
