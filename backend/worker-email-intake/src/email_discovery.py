"""Helpers for invoice email subject discovery and sender normalization."""

from __future__ import annotations

DISCOVERY_SUBJECT_KEYWORDS: tuple[str, ...] = (
    "invoice",
    "tax invoice",
    "bill",
    "receipt",
    "statement",
    "payment due",
    "remittance",
    "purchase order",
)


def normalize_email_address(value: str) -> str:
    return value.strip().lower()


def matches_discovery_subject(
    subject: str, keywords: tuple[str, ...] = DISCOVERY_SUBJECT_KEYWORDS
) -> bool:
    normalized_subject = subject.strip().lower()
    if not normalized_subject:
        return False
    return any(keyword in normalized_subject for keyword in keywords)
