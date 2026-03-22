"""Tests for CategoryAssigner -- priority chain, vendor-specific, unresolved."""

from dataclasses import dataclass

from shared.normalization.category_assigner import CategoryAssigner


@dataclass
class MockCategory:
    id: str
    code: str
    display_name: str = ""
    default_account: int | None = None
    default_sub_account: int | None = None


@dataclass
class MockRule:
    id: str
    category_id: str
    match_mode: str = "contains"
    match_source: str = "description"
    match_value: str = ""
    vendor_name_pattern: str | None = None
    priority: int = 0
    is_active: bool = True


class TestBasicAssignment:
    def test_description_contains_match(self):
        cats = [MockCategory(id="c1", code="COS-SEAFOOD")]
        rules = [MockRule(id="r1", category_id="c1", match_value="shrimp")]
        assigner = CategoryAssigner(rules, cats)
        result = assigner.assign({"description": "Fresh Gulf Shrimp 16/20"})
        assert result.status == "matched"
        assert result.category_code == "COS-SEAFOOD"

    def test_item_code_exact_match(self):
        cats = [MockCategory(id="c1", code="COS-MEAT")]
        rules = [MockRule(id="r1", category_id="c1",
                          match_source="item_code", match_mode="exact",
                          match_value="MEAT-001")]
        assigner = CategoryAssigner(rules, cats)
        result = assigner.assign({"item_code": "MEAT-001", "description": "Beef"})
        assert result.status == "matched"
        assert result.category_code == "COS-MEAT"

    def test_unresolved_when_no_match(self):
        cats = [MockCategory(id="c1", code="COS-MEAT")]
        rules = [MockRule(id="r1", category_id="c1", match_value="meat")]
        assigner = CategoryAssigner(rules, cats)
        result = assigner.assign({"description": "Paper Towels"})
        assert result.status == "unresolved"


class TestPriority:
    def test_higher_priority_wins(self):
        cats = [
            MockCategory(id="c1", code="COS-OTHER"),
            MockCategory(id="c2", code="COS-SEAFOOD"),
        ]
        rules = [
            MockRule(id="r1", category_id="c1", match_value="fish", priority=0),
            MockRule(id="r2", category_id="c2", match_value="fish", priority=10),
        ]
        assigner = CategoryAssigner(rules, cats)
        result = assigner.assign({"description": "Fresh Fish"})
        assert result.category_code == "COS-SEAFOOD"
        assert result.rule_id == "r2"


class TestVendorSpecific:
    def test_vendor_rule_matches(self):
        cats = [MockCategory(id="c1", code="COS-PRODUCE")]
        rules = [MockRule(id="r1", category_id="c1",
                          match_value="tomato",
                          vendor_name_pattern="Fresh%")]
        assigner = CategoryAssigner(rules, cats)
        result = assigner.assign(
            {"description": "Roma Tomato"},
            vendor_name="Fresh Direct",
        )
        assert result.status == "matched"

    def test_vendor_rule_skipped_wrong_vendor(self):
        cats = [MockCategory(id="c1", code="COS-PRODUCE")]
        rules = [MockRule(id="r1", category_id="c1",
                          match_value="tomato",
                          vendor_name_pattern="Fresh%")]
        assigner = CategoryAssigner(rules, cats)
        result = assigner.assign(
            {"description": "Roma Tomato"},
            vendor_name="Sysco",
        )
        assert result.status == "unresolved"


class TestInactive:
    def test_inactive_rule_skipped(self):
        cats = [MockCategory(id="c1", code="COS-MEAT")]
        rules = [MockRule(id="r1", category_id="c1", match_value="beef", is_active=False)]
        assigner = CategoryAssigner(rules, cats)
        result = assigner.assign({"description": "Beef Patties"})
        assert result.status == "unresolved"


class TestAccountMapping:
    def test_matched_category_includes_account(self):
        cats = [MockCategory(id="c1", code="COS-SEAFOOD",
                             default_account=5100, default_sub_account=10)]
        rules = [MockRule(id="r1", category_id="c1", match_value="shrimp")]
        assigner = CategoryAssigner(rules, cats)
        result = assigner.assign({"description": "Fresh Gulf Shrimp 16/20"})
        assert result.status == "matched"
        assert result.default_account == 5100
        assert result.default_sub_account == 10

    def test_matched_category_with_no_account(self):
        cats = [MockCategory(id="c1", code="COS-OTHER")]
        rules = [MockRule(id="r1", category_id="c1", match_value="towels")]
        assigner = CategoryAssigner(rules, cats)
        result = assigner.assign({"description": "Paper Towels"})
        assert result.status == "matched"
        assert result.default_account is None
        assert result.default_sub_account is None

    def test_lookup_account_by_code(self):
        cats = [MockCategory(id="c1", code="COS-MEAT",
                             default_account=5100, default_sub_account=20)]
        assigner = CategoryAssigner([], cats)
        result = assigner.lookup_account_by_code("COS-MEAT")
        assert result.status == "matched"
        assert result.default_account == 5100
        assert result.default_sub_account == 20

    def test_lookup_account_by_code_case_insensitive(self):
        cats = [MockCategory(id="c1", code="COS-MEAT",
                             default_account=5100, default_sub_account=20)]
        assigner = CategoryAssigner([], cats)
        result = assigner.lookup_account_by_code("cos-meat")
        assert result.status == "matched"
        assert result.default_account == 5100

    def test_lookup_account_by_code_not_found(self):
        cats = [MockCategory(id="c1", code="COS-MEAT")]
        assigner = CategoryAssigner([], cats)
        result = assigner.lookup_account_by_code("COS-UNKNOWN")
        assert result.status == "unresolved"


class TestRegexMatch:
    def test_regex_rule(self):
        cats = [MockCategory(id="c1", code="COS-BEER")]
        rules = [MockRule(id="r1", category_id="c1",
                          match_mode="regex",
                          match_value=r"(?i)(IPA|lager|stout|ale)")]
        assigner = CategoryAssigner(rules, cats)
        result = assigner.assign({"description": "Sierra Nevada Pale Ale 12pk"})
        assert result.status == "matched"
        assert result.category_code == "COS-BEER"
