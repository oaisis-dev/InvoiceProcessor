from src.email_discovery import (
    DISCOVERY_SUBJECT_KEYWORDS,
    matches_discovery_subject,
    normalize_email_address,
)


class TestNormalizeEmailAddress:
    def test_lowercases_and_trims(self) -> None:
        assert normalize_email_address(" Billing@Vendor.com ") == "billing@vendor.com"


class TestMatchesDiscoverySubject:
    def test_matches_known_invoice_keywords_case_insensitively(self) -> None:
        assert matches_discovery_subject("Tax Invoice for March") is True
        assert matches_discovery_subject("PAYMENT DUE reminder") is True

    def test_returns_false_for_blank_or_non_matching_subjects(self) -> None:
        assert matches_discovery_subject("") is False
        assert matches_discovery_subject("Weekly team update") is False

    def test_uses_the_built_in_keyword_list(self) -> None:
        assert "invoice" in DISCOVERY_SUBJECT_KEYWORDS
        assert "remittance" in DISCOVERY_SUBJECT_KEYWORDS
