// Core
export { SupabaseClientManager } from "./db.js";
export * from "./enums.js";
export * from "./models.js";

// Logging
export { createLogger } from "./logger.js";
export type { Logger, LogLevel, LogContext, LogEntry } from "./logger.js";
export { requestLogging } from "./logging-middleware.js";
export type {
  RequestLoggingOpts,
  LoggingVariables,
} from "./logging-middleware.js";

// Auth
export type { OrgAuthContext, AdminAuthContext } from "./auth/types.js";
export { clerkAuth } from "./auth/clerk-middleware.js";
export {
  adminAuth,
  adminAuthWithPermissions,
  checkPermission,
} from "./auth/admin-middleware.js";

// Errors
export {
  InboxAuthError,
  InboxSyncError,
  isInboxAuthError,
  isInboxSyncError,
} from "./errors/inbox-errors.js";
export type {
  InboxAuthErrorCode,
  InboxSyncErrorCode,
  InboxProvider,
} from "./errors/inbox-errors.js";

// Utils
export { generateDeterministicId } from "./utils/generate-deterministic-id.js";
export {
  convertDocxToPdfViaOcr,
  DocxConversionHttpError,
  replaceDocxExtensionWithPdf,
} from "./utils/docx-conversion-client.js";
export type { ConvertDocxOptions } from "./utils/docx-conversion-client.js";

// Repositories — invoices
export { InvoiceRepository } from "./repositories/invoices/invoice-repo.js";
export { LineItemRepository } from "./repositories/invoices/line-item-repo.js";
export { ProcessingJobRepository } from "./repositories/invoices/processing-job-repo.js";
export { StatsRepository } from "./repositories/invoices/stats-repo.js";
export { FormatOptionsRepository } from "./repositories/invoices/format-options-repo.js";

// Repositories — email
export { EmailIngestionRepository } from "./repositories/email/email-ingestion-repo.js";
export { EmailAccountRepository } from "./repositories/email/email-account-repo.js";
export { EmailSenderRepository } from "./repositories/email/email-sender-repo.js";
export { EmailBlocklistRepository } from "./repositories/email/email-blocklist-repo.js";

// Repositories — org data model
export { OrgCanonicalFieldRepository } from "./repositories/org/org-canonical-field-repo.js";
export { OrgCategoryRepository } from "./repositories/org/org-category-repo.js";
export { OrgCategoryRuleRepository } from "./repositories/org/org-category-rule-repo.js";
export { OrgCategoryRecommendationRepository } from "./repositories/org/org-category-recommendation-repo.js";
export { OrgNormalizationSettingsRepository } from "./repositories/org/org-normalization-settings-repo.js";
export { OrgTermMappingRepository } from "./repositories/org/org-term-mapping-repo.js";
export { OrgTermRecommendationRepository } from "./repositories/org/org-term-recommendation-repo.js";
export { OrgSectionRepository } from "./repositories/org/org-section-repo.js";
export { CanonicalFieldsRepository } from "./repositories/org/canonical-fields-repo.js";
export type {
  CanonicalFieldSpec,
  CanonicalFieldSectionType,
  CanonicalFieldDataType,
} from "./repositories/org/canonical-fields-repo.js";

// Repositories — system data model
export { SystemCanonicalFieldRepository } from "./repositories/system/system-canonical-field-repo.js";
export { SystemCategoryRepository } from "./repositories/system/system-category-repo.js";
export { SystemCategoryRuleRepository } from "./repositories/system/system-category-rule-repo.js";
export { SystemCategoryRecommendationRepository } from "./repositories/system/system-category-recommendation-repo.js";
export { SystemNormalizationSettingsRepository } from "./repositories/system/system-normalization-settings-repo.js";
export { SystemTermMappingRepository } from "./repositories/system/system-term-mapping-repo.js";
export { SystemTermRecommendationRepository } from "./repositories/system/system-term-recommendation-repo.js";
export { ValueTypeRepository } from "./repositories/system/value-type-repo.js";

// Repositories — admin
export { OrganizationAdminRepository } from "./repositories/admin/organization-admin-repo.js";
export { PlatformAdminRepository } from "./repositories/admin/platform-admin-repo.js";
export { PlatformSettingsRepository } from "./repositories/admin/platform-settings-repo.js";
export { SubscriptionAdminRepository } from "./repositories/admin/subscription-admin-repo.js";
export { UserAdminRepository } from "./repositories/admin/user-admin-repo.js";

// Repositories — misc
export { ContactRequestRepository } from "./repositories/misc/contact-request-repo.js";
export {
  LearningEntryRepository,
  LearningCompactedRepository,
} from "./repositories/misc/learning-repo.js";

// Services
export { CorrectionDetectionService } from "./services/correction-detection-service.js";
export type { DetectedCorrection } from "./services/correction-detection-service.js";
export { FormatOptionsService } from "./services/format-options-service.js";
export {
  OrgCanonicalFieldService,
  FieldKeyConflictError,
  UnknownSectionError,
} from "./services/org-canonical-field-service.js";
export {
  OrgSectionService,
  SystemSectionReadOnlyError,
  SectionKeyConflictError,
} from "./services/org-section-service.js";
export { OrgCategoryService } from "./services/org-category-service.js";
export { OrgNormalizationSettingsService } from "./services/org-normalization-settings-service.js";
export { OrgRecommendationService } from "./services/org-recommendation-service.js";
export { OrgTermMappingService } from "./services/org-term-mapping-service.js";
export { SystemConfigService } from "./services/system-config-service.js";
export { SystemRecommendationService } from "./services/system-recommendation-service.js";

// Normalization
export { NormalizationEngine } from "./normalization/engine.js";
export { FieldMapper } from "./normalization/field-mapper.js";
export { CategoryAssigner } from "./normalization/category-assigner.js";
export { ValueCaster } from "./normalization/value-caster.js";
export { Projector } from "./normalization/projector.js";
export { SettingsResolver } from "./normalization/settings-resolver.js";
export { vendorMatches, normalizeText } from "./normalization/_utils.js";
export type {
  NormalizationDefaults,
  EffectiveSettings,
  OrgConfig,
  SystemConfig,
  MappingResult,
  CastResult,
  CategoryResult,
  NormalizedLineItem,
  NormalizationResult,
} from "./normalization/types.js";
export { NORMALIZATION_DEFAULTS } from "./normalization/types.js";
