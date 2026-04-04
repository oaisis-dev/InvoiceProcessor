from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any


@dataclass
class InvoiceRecord:
    id: str
    org_id: str
    status: str
    source: str
    original_filename: str
    stored_path: str
    file_hash: str | None = None
    location_id: str | None = None
    processing_stage: str | None = None
    vendor_name: str | None = None
    invoice_number: str | None = None
    invoice_date: str | None = None
    total_amount: float | None = None
    metadata: dict[str, Any] = field(default_factory=dict)
    raw_text: str | None = None
    confidence_scores: dict[str, Any] | None = None
    error_message: str | None = None
    progress: int = 0
    uploaded_at: datetime | None = None
    processed_at: datetime | None = None
    pdf_bytes: bytes | None = None  # in-memory PDF for pipeline (not persisted)
    page_texts: list[str] = field(default_factory=list)  # in-memory, not persisted
    page_confidences: list[float] = field(default_factory=list)  # in-memory, not persisted
    # Duplicate detection
    duplicate_status: str = "unchecked"
    duplicate_of: str | None = None
    duplicate_group_id: str | None = None
    # Total mismatch flag
    has_total_mismatch: bool = False
    # Non-invoice detection flag
    is_non_invoice: bool = False
    # Normalization columns (Phase 1)
    raw_extraction: dict[str, Any] = field(default_factory=dict)
    normalized_document: dict[str, Any] = field(default_factory=dict)
    normalization_status: str = "pending"
    normalized_with_config_version: int | None = None
    needs_reexport: bool = False
    # LLM-detected normalization settings (Phase S)
    detected_settings: dict[str, str] = field(default_factory=dict)


@dataclass
class LineItem:
    id: str
    invoice_id: str
    sort_order: int
    quantity: float | None = None
    size: str | None = None
    unit: str | None = None
    description: str | None = None
    item_code: str | None = None
    unit_price: float | None = None
    extended_price: float | None = None
    tax_amount: float | None = None
    category: str | None = None
    account: int | None = None
    sub_account: int | None = None
    extra: dict[str, Any] = field(default_factory=dict)
    # Normalization columns (Phase 1)
    raw_payload: list[dict[str, Any]] = field(default_factory=list)
    normalized_payload: dict[str, Any] = field(default_factory=dict)
    normalization_status: str = "pending"
    unresolved_labels: list[str] = field(default_factory=list)
    excluded_labels: list[str] = field(default_factory=list)
    matched_mapping_ids: list[str] = field(default_factory=list)


@dataclass
class ProcessingJob:
    id: str
    invoice_id: str
    attempt: int
    status: str
    stage: str | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None
    error_message: str | None = None


@dataclass
class EmailIngestion:
    id: str
    org_id: str
    location_id: str | None
    message_id: str
    from_email: str
    subject: str
    status: str
    mark_read_status: str = "pending"
    mark_read_error: str | None = None
    marked_read_at: datetime | None = None
    attachment_count: int = 0
    error_message: str | None = None
    received_at: datetime | None = None
    processed_at: datetime | None = None


@dataclass
class CanonicalValueType:
    id: str
    code: str
    display_name: str
    base_kind: str
    parse_hint: dict[str, Any] = field(default_factory=dict)
    display_format: dict[str, Any] = field(default_factory=dict)
    validation_rules: dict[str, Any] = field(default_factory=dict)
    input_widget: str = "text"
    is_active: bool = True
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class SystemCanonicalField:
    id: str
    section_type: str
    field_key: str
    display_name: str
    value_type_id: str
    type_metadata: dict[str, Any] = field(default_factory=dict)
    is_required: bool = False
    show_in_review: bool = True
    show_in_export: bool = True
    sort_order: int = 0
    is_active: bool = True
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class SystemTermMapping:
    id: str
    canonical_field_id: str
    section_type: str
    match_mode: str = "exact"
    match_value: str = ""
    vendor_name_pattern: str | None = None
    priority: int = 0
    is_active: bool = True
    is_ignored: bool = False
    cast_options: dict[str, Any] = field(default_factory=dict)
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class SystemCategory:
    id: str
    code: str
    display_name: str
    description: str | None = None
    default_account: int | None = None
    default_sub_account: int | None = None
    sort_order: int = 0
    is_active: bool = True
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class SystemCategoryRule:
    id: str
    category_id: str
    match_mode: str = "contains"
    match_source: str = "description"
    match_value: str = ""
    vendor_name_pattern: str | None = None
    priority: int = 0
    is_active: bool = True
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class SystemNormalizationSetting:
    id: str
    vendor_name_pattern: str
    setting_key: str
    value: str
    promoted_by: str | None = None
    promoted_from_signal: str | None = None
    is_active: bool = True
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class SystemTermRecommendation:
    id: str
    raw_label: str
    section_type: str
    vendor_name_pattern: str | None = None
    suggested_field_key: str | None = None
    org_count: int = 1
    total_occurrences: int = 1
    status: str = "pending"
    promoted_to_id: str | None = None
    reviewed_by: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class SystemCategoryRecommendation:
    id: str
    raw_description: str
    vendor_name_pattern: str | None = None
    suggested_category_code: str | None = None
    org_count: int = 1
    total_occurrences: int = 1
    status: str = "pending"
    promoted_to_id: str | None = None
    reviewed_by: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class FormatOption:
    id: str
    setting_key: str
    option_value: str
    display_label: str
    region_hint: str | None = None
    sort_order: int = 0
    is_active: bool = True
    is_default: bool = False
    created_at: datetime | None = None


@dataclass
class OrgCanonicalField:
    id: str
    org_id: str
    section_type: str
    field_key: str
    display_name: str
    value_type_id: str
    source_system_field_id: str | None = None
    type_metadata: dict[str, Any] = field(default_factory=dict)
    is_required: bool = False
    show_in_review: bool = True
    show_in_export: bool = True
    sort_order: int = 0
    is_active: bool = True
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class OrgTermMapping:
    id: str
    org_id: str
    canonical_field_id: str
    section_type: str
    match_mode: str = "exact"
    match_value: str = ""
    source_system_mapping_id: str | None = None
    vendor_name_pattern: str | None = None
    priority: int = 0
    is_active: bool = True
    is_ignored: bool = False
    cast_options: dict[str, Any] = field(default_factory=dict)
    source: str = "admin"
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class OrgCategory:
    id: str
    org_id: str
    code: str
    display_name: str
    source_system_category_id: str | None = None
    description: str | None = None
    default_account: int | None = None
    default_sub_account: int | None = None
    sort_order: int = 0
    is_active: bool = True
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class OrgCategoryRule:
    id: str
    org_id: str
    category_id: str
    match_mode: str = "contains"
    match_source: str = "description"
    match_value: str = ""
    source_system_rule_id: str | None = None
    vendor_name_pattern: str | None = None
    priority: int = 0
    is_active: bool = True
    source: str = "admin"
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class OrgNormalizationSetting:
    id: str
    org_id: str
    setting_key: str
    value: str
    vendor_name_pattern: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class OrgTermRecommendation:
    id: str
    org_id: str
    raw_label: str
    section_type: str
    vendor_name: str | None = None
    suggested_field_key: str | None = None
    occurrence_count: int = 1
    sample_invoice_id: str | None = None
    status: str = "pending"
    resolved_mapping_id: str | None = None
    source: str = "pipeline"
    recommendation_type: str = "field_mapping"
    context: dict[str, Any] = field(default_factory=dict)
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class OrgCategoryRecommendation:
    id: str
    org_id: str
    raw_description: str
    vendor_name: str | None = None
    suggested_category_code: str | None = None
    occurrence_count: int = 1
    sample_invoice_id: str | None = None
    status: str = "pending"
    resolved_rule_id: str | None = None
    source: str = "pipeline"
    context: dict[str, Any] = field(default_factory=dict)
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class EmailAttachmentRecord:
    id: str
    email_ingestion_id: str
    invoice_id: str | None
    filename: str
    status: str
    stored_path: str | None = None
    error_message: str | None = None
