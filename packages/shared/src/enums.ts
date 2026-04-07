export const InvoiceStatus = {
  uploaded: "uploaded",
  queued: "queued",
  processing: "processing",
  ready_for_review: "ready_for_review",
  failed: "failed",
  cancelled: "cancelled",
  approved: "approved",
  exported: "exported",
} as const;
export type InvoiceStatus = (typeof InvoiceStatus)[keyof typeof InvoiceStatus];

export const ProcessingStage = {
  rotate_pdf: "rotate_pdf",
  ocr: "ocr",
  extraction: "extraction",
  verification: "verification",
  duplicate_check: "duplicate_check",
  validation: "validation",
  classification: "classification",
  normalization: "normalization",
} as const;
export type ProcessingStage =
  (typeof ProcessingStage)[keyof typeof ProcessingStage];

export const JobStatus = {
  pending: "pending",
  running: "running",
  completed: "completed",
  failed: "failed",
} as const;
export type JobStatus = (typeof JobStatus)[keyof typeof JobStatus];

export const Source = {
  web_upload: "web_upload",
  email: "email",
} as const;
export type Source = (typeof Source)[keyof typeof Source];

export const EmailIngestionStatus = {
  received: "received",
  processing: "processing",
  completed: "completed",
  failed: "failed",
  pending: "pending",
  other: "other",
} as const;
export type EmailIngestionStatus =
  (typeof EmailIngestionStatus)[keyof typeof EmailIngestionStatus];

export const EmailAttachmentStatus = {
  pending: "pending",
  queued: "queued",
  skipped: "skipped",
  failed: "failed",
} as const;
export type EmailAttachmentStatus =
  (typeof EmailAttachmentStatus)[keyof typeof EmailAttachmentStatus];

export const NormalizationStatus = {
  pending: "pending",
  completed: "completed",
  failed: "failed",
  skipped: "skipped",
} as const;
export type NormalizationStatus =
  (typeof NormalizationStatus)[keyof typeof NormalizationStatus];

export const SectionType = {
  header: "header",
  line_item: "line_item",
  summary: "summary",
} as const;
export type SectionType = (typeof SectionType)[keyof typeof SectionType];

export const MatchMode = {
  exact: "exact",
  contains: "contains",
  regex: "regex",
  normalized_exact: "normalized_exact",
} as const;
export type MatchMode = (typeof MatchMode)[keyof typeof MatchMode];

export const MatchSource = {
  description: "description",
  item_code: "item_code",
  section: "section",
} as const;
export type MatchSource = (typeof MatchSource)[keyof typeof MatchSource];

export const RecommendationStatus = {
  pending: "pending",
  resolved: "resolved",
  dismissed: "dismissed",
} as const;
export type RecommendationStatus =
  (typeof RecommendationStatus)[keyof typeof RecommendationStatus];

export const SystemRecommendationStatus = {
  pending: "pending",
  promoted: "promoted",
  dismissed: "dismissed",
} as const;
export type SystemRecommendationStatus =
  (typeof SystemRecommendationStatus)[keyof typeof SystemRecommendationStatus];

export const RecommendationType = {
  field_mapping: "field_mapping",
  setting_hint: "setting_hint",
  parse_failure: "parse_failure",
} as const;
export type RecommendationType =
  (typeof RecommendationType)[keyof typeof RecommendationType];

export const RecommendationSource = {
  pipeline: "pipeline",
  reviewer_correction: "reviewer_correction",
} as const;
export type RecommendationSource =
  (typeof RecommendationSource)[keyof typeof RecommendationSource];

export const OrgConfigSource = {
  admin: "admin",
  org_admin_approved: "org_admin_approved",
} as const;
export type OrgConfigSource =
  (typeof OrgConfigSource)[keyof typeof OrgConfigSource];
