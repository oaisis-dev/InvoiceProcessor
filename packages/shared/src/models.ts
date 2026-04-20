export interface InvoiceRecord {
  id: string;
  org_id: string;
  status: string;
  source: string;
  original_filename: string;
  stored_path: string;
  file_hash: string | null;
  location_id: string | null;
  processing_stage: string | null;
  vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  total_amount: number | null;
  metadata: Record<string, unknown>;
  raw_text: string | null;
  confidence_scores: Record<string, unknown> | null;
  error_message: string | null;
  progress: number;
  uploaded_at: string | null;
  processed_at: string | null;
  pdf_bytes: Uint8Array | null;
  page_texts: string[];
  page_confidences: number[];
  duplicate_status: string;
  duplicate_of: string | null;
  duplicate_group_id: string | null;
  has_total_mismatch: boolean;
  is_non_invoice: boolean;
  raw_extraction: Record<string, unknown>;
  normalized_document: Record<string, unknown>;
  normalization_status: string;
  normalized_with_config_version: number | null;
  needs_reexport: boolean;
  uploaded_by: string | null;
  parent_invoice_id: string | null;
}

export interface LineItem {
  id: string;
  invoice_id: string;
  sort_order: number;
  quantity: number | null;
  size: string | null;
  unit: string | null;
  description: string | null;
  item_code: string | null;
  unit_price: number | null;
  extended_price: number | null;
  tax_amount: number | null;
  category: string | null;
  account: number | null;
  sub_account: number | null;
  extra: Record<string, unknown>;
  raw_payload: Record<string, unknown>[];
  normalized_payload: Record<string, unknown>;
  normalization_status: string;
  unresolved_labels: string[];
  excluded_labels: string[];
  matched_mapping_ids: string[];
}

export interface ProcessingJob {
  id: string;
  invoice_id: string;
  attempt: number;
  status: string;
  stage: string | null;
  started_at: string | null;
  completed_at: string | null;
  error_message: string | null;
}

export interface EmailIngestion {
  id: string;
  org_id: string;
  location_id: string | null;
  message_id: string;
  from_email: string;
  subject: string;
  status: string;
  mark_read_status: string;
  mark_read_error: string | null;
  marked_read_at: string | null;
  attachment_count: number;
  error_message: string | null;
  received_at: string | null;
  processed_at: string | null;
}

export interface CanonicalValueType {
  id: string;
  code: string;
  display_name: string;
  base_kind: string;
  parse_hint: Record<string, unknown>;
  display_format: Record<string, unknown>;
  validation_rules: Record<string, unknown>;
  input_widget: string;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface SystemCanonicalField {
  id: string;
  section_type: string;
  field_key: string;
  display_name: string;
  value_type_id: string;
  type_metadata: Record<string, unknown>;
  is_required: boolean;
  show_in_review: boolean;
  show_in_export: boolean;
  sort_order: number;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface SystemTermMapping {
  id: string;
  canonical_field_id: string;
  section_type: string;
  match_mode: string;
  match_value: string;
  vendor_name_pattern: string | null;
  priority: number;
  is_active: boolean;
  is_ignored: boolean;
  cast_options: Record<string, unknown>;
  created_at: string | null;
  updated_at: string | null;
}

export interface SystemCategory {
  id: string;
  code: string;
  display_name: string;
  description: string | null;
  default_account: number | null;
  default_sub_account: number | null;
  sort_order: number;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface SystemCategoryRule {
  id: string;
  category_id: string;
  match_mode: string;
  match_source: string;
  match_value: string;
  vendor_name_pattern: string | null;
  priority: number;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface SystemNormalizationSetting {
  id: string;
  vendor_name_pattern: string;
  setting_key: string;
  value: string;
  promoted_by: string | null;
  promoted_from_signal: string | null;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface SystemTermRecommendation {
  id: string;
  raw_label: string;
  section_type: string;
  vendor_name_pattern: string | null;
  suggested_field_key: string | null;
  org_count: number;
  total_occurrences: number;
  status: string;
  promoted_to_id: string | null;
  reviewed_by: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface SystemCategoryRecommendation {
  id: string;
  raw_description: string;
  vendor_name_pattern: string | null;
  suggested_category_code: string | null;
  org_count: number;
  total_occurrences: number;
  status: string;
  promoted_to_id: string | null;
  reviewed_by: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface FormatOption {
  id: string;
  setting_key: string;
  option_value: string;
  display_label: string;
  region_hint: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string | null;
}

export interface OrgCanonicalField {
  id: string;
  org_id: string;
  section_type: string;
  field_key: string;
  display_name: string;
  value_type_id: string;
  source_system_field_id: string | null;
  type_metadata: Record<string, unknown>;
  is_required: boolean;
  show_in_review: boolean;
  show_in_export: boolean;
  sort_order: number;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface OrgSection {
  id: string;
  org_id: string;
  key: string;
  display_name: string;
  sort_order: number;
  is_active: boolean;
  is_system: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface OrgTermMapping {
  id: string;
  org_id: string;
  canonical_field_id: string;
  section_type: string;
  match_mode: string;
  match_value: string;
  source_system_mapping_id: string | null;
  vendor_name_pattern: string | null;
  priority: number;
  is_active: boolean;
  is_ignored: boolean;
  cast_options: Record<string, unknown>;
  source: string;
  created_at: string | null;
  updated_at: string | null;
}

export interface OrgCategory {
  id: string;
  org_id: string;
  code: string;
  display_name: string;
  source_system_category_id: string | null;
  description: string | null;
  default_account: number | null;
  default_sub_account: number | null;
  sort_order: number;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface OrgCategoryRule {
  id: string;
  org_id: string;
  category_id: string;
  match_mode: string;
  match_source: string;
  match_value: string;
  source_system_rule_id: string | null;
  vendor_name_pattern: string | null;
  priority: number;
  is_active: boolean;
  source: string;
  created_at: string | null;
  updated_at: string | null;
}

export interface OrgNormalizationSetting {
  id: string;
  org_id: string;
  setting_key: string;
  value: string;
  vendor_name_pattern: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface OrgTermRecommendation {
  id: string;
  org_id: string;
  raw_label: string;
  section_type: string;
  vendor_name: string | null;
  suggested_field_key: string | null;
  occurrence_count: number;
  sample_invoice_id: string | null;
  status: string;
  resolved_mapping_id: string | null;
  source: string;
  recommendation_type: string;
  context: Record<string, unknown>;
  created_at: string | null;
  updated_at: string | null;
}

export interface OrgCategoryRecommendation {
  id: string;
  org_id: string;
  raw_description: string;
  vendor_name: string | null;
  suggested_category_code: string | null;
  occurrence_count: number;
  sample_invoice_id: string | null;
  status: string;
  resolved_rule_id: string | null;
  source: string;
  context: Record<string, unknown>;
  created_at: string | null;
  updated_at: string | null;
}

export interface EmailAttachmentRecord {
  id: string;
  email_ingestion_id: string;
  invoice_id: string | null;
  filename: string;
  status: string;
  stored_path: string | null;
  error_message: string | null;
}

export interface LearningEntry {
  id: string;
  org_id: string;
  type: string;
  subject: string | null;
  original: string | null;
  corrected: string | null;
  context: Record<string, unknown>;
  source: string;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface CompactedLearning {
  org_id: string;
  prompt_text: string;
  rules: Record<string, unknown>[];
  entry_hash: string;
  entry_count: number;
  updated_at: string | null;
}
