"""Tests for the post-extraction due_date fabrication backstop."""

from src.extraction.engine import _null_fabricated_due_date


def _dyn(due_date: str | None, raw_labels: list[str], raw_shape: str = "dict") -> dict:
    """Build a minimal dynamic dict with the given due_date and raw labels.

    `raw_shape='dict'` mirrors the post-fold worker shape; `raw_shape='list'`
    mirrors the pre-fold dynamic Pydantic shape (`list[{label, value}]`).
    """
    if raw_shape == "dict":
        raw_details: object = {label: "value" for label in raw_labels}
    else:
        raw_details = [{"label": label, "value": "value"} for label in raw_labels]
    return {
        "raw": {"details": raw_details, "line_items": []},
        "canonical": {
            "details": {"due_date": due_date, "invoice_date": "2026-04-03"},
            "line_items": [],
            "document_type": "invoice",
            "is_invoice_confidence": 1.0,
        },
    }


class TestNullFabricatedDueDate:
    def test_nulls_when_no_due_label(self):
        dyn = _dyn("2026-04-17", raw_labels=["Invoice number", "Date of issue", "Total"])
        _null_fabricated_due_date(dyn)
        assert dyn["canonical"]["details"]["due_date"] is None

    def test_keeps_when_due_date_label_present(self):
        dyn = _dyn("2026-04-17", raw_labels=["Invoice number", "Due Date", "Total"])
        _null_fabricated_due_date(dyn)
        assert dyn["canonical"]["details"]["due_date"] == "2026-04-17"

    def test_keeps_when_payment_due_label_present(self):
        dyn = _dyn("2026-04-17", raw_labels=["Payment Due"])
        _null_fabricated_due_date(dyn)
        assert dyn["canonical"]["details"]["due_date"] == "2026-04-17"

    def test_case_insensitive(self):
        dyn = _dyn("2026-04-17", raw_labels=["DUE DATE"])
        _null_fabricated_due_date(dyn)
        assert dyn["canonical"]["details"]["due_date"] == "2026-04-17"

    def test_noop_when_due_date_already_null(self):
        dyn = _dyn(None, raw_labels=["Invoice number"])
        _null_fabricated_due_date(dyn)
        assert dyn["canonical"]["details"]["due_date"] is None

    def test_works_on_list_form_raw_details(self):
        """Engine runs this on the pre-fold list[{label, value}] shape."""
        dyn = _dyn(
            "2026-04-17",
            raw_labels=["Invoice number", "Date of issue"],
            raw_shape="list",
        )
        _null_fabricated_due_date(dyn)
        assert dyn["canonical"]["details"]["due_date"] is None

    def test_echeance_label_recognised(self):
        """French due-date label still counts."""
        dyn = _dyn("2026-04-17", raw_labels=["Échéance"])
        _null_fabricated_due_date(dyn)
        assert dyn["canonical"]["details"]["due_date"] == "2026-04-17"
