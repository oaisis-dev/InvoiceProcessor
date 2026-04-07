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

// Repositories
export { InvoiceRepository } from "./repositories/invoice-repo.js";
export { LineItemRepository } from "./repositories/line-item-repo.js";
export { ProcessingJobRepository } from "./repositories/processing-job-repo.js";
export { EmailIngestionRepository } from "./repositories/email-ingestion-repo.js";
export { EmailAccountRepository } from "./repositories/email-account-repo.js";
export { EmailSenderRepository } from "./repositories/email-sender-repo.js";
export { EmailBlocklistRepository } from "./repositories/email-blocklist-repo.js";
export { ContactRequestRepository } from "./repositories/contact-request-repo.js";
export { FormatOptionsRepository } from "./repositories/format-options-repo.js";
export {
  LearningEntryRepository,
  LearningCompactedRepository,
} from "./repositories/learning-repo.js";
export { OrgCanonicalFieldRepository } from "./repositories/org-canonical-field-repo.js";
export { OrgCategoryRepository } from "./repositories/org-category-repo.js";
export { OrgCategoryRuleRepository } from "./repositories/org-category-rule-repo.js";
export { OrgCategoryRecommendationRepository } from "./repositories/org-category-recommendation-repo.js";
export { OrgNormalizationSettingsRepository } from "./repositories/org-normalization-settings-repo.js";
export { OrgTermMappingRepository } from "./repositories/org-term-mapping-repo.js";
export { OrgTermRecommendationRepository } from "./repositories/org-term-recommendation-repo.js";
export { OrganizationAdminRepository } from "./repositories/organization-admin-repo.js";
export { PlatformAdminRepository } from "./repositories/platform-admin-repo.js";
export { PlatformSettingsRepository } from "./repositories/platform-settings-repo.js";
export { StatsRepository } from "./repositories/stats-repo.js";
export { SubscriptionAdminRepository } from "./repositories/subscription-admin-repo.js";
export { SystemCanonicalFieldRepository } from "./repositories/system-canonical-field-repo.js";
export { SystemCategoryRepository } from "./repositories/system-category-repo.js";
export { SystemCategoryRuleRepository } from "./repositories/system-category-rule-repo.js";
export { SystemCategoryRecommendationRepository } from "./repositories/system-category-recommendation-repo.js";
export { SystemNormalizationSettingsRepository } from "./repositories/system-normalization-settings-repo.js";
export { SystemTermMappingRepository } from "./repositories/system-term-mapping-repo.js";
export { SystemTermRecommendationRepository } from "./repositories/system-term-recommendation-repo.js";
export { UserAdminRepository } from "./repositories/user-admin-repo.js";
export { ValueTypeRepository } from "./repositories/value-type-repo.js";

// Services
export { CorrectionDetectionService } from "./services/correction-detection-service.js";
export type { DetectedCorrection } from "./services/correction-detection-service.js";
export { FormatOptionsService } from "./services/format-options-service.js";
export { OrgCanonicalFieldService } from "./services/org-canonical-field-service.js";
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
