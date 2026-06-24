/**
 * Dependency injection container — creates repos and services from env config.
 *
 * Singleton: built once at startup, set on Hono context via containerMiddleware.
 */

import type { MiddlewareHandler } from "hono";
import type { InvoiceProcessorEnv } from "./types";

// Core
import {
  SupabaseClientManager,
  // Org repos
  OrgCanonicalFieldRepository,
  OrgCategoryRepository,
  OrgCategoryRuleRepository,
  OrgCategoryRecommendationRepository,
  OrgNormalizationSettingsRepository,
  OrgSectionRepository,
  OrgTermMappingRepository,
  OrgTermRecommendationRepository,
  // System repos
  SystemCanonicalFieldRepository,
  SystemCategoryRepository,
  SystemCategoryRuleRepository,
  SystemCategoryRecommendationRepository,
  SystemNormalizationSettingsRepository,
  SystemTermMappingRepository,
  SystemTermRecommendationRepository,
  // Admin repos
  PlatformAdminRepository,
  OrganizationAdminRepository,
  UserAdminRepository,
  SubscriptionAdminRepository,
  PlatformSettingsRepository,
  StatsRepository,
  FormatOptionsRepository,
  ContactRequestRepository,
  // Services
  OrgCanonicalFieldService,
  OrgCategoryService,
  OrgNormalizationSettingsService,
  OrgRecommendationService,
  OrgSectionService,
  OrgTermMappingService,
  SystemConfigService,
  SystemRecommendationService,
  CorrectionDetectionService,
  FormatOptionsService,
} from "@invoiceprocessor/shared";

import {
  NotificationService,
  ActivityEventRepository,
  UserNotificationRepository,
  AdminNotificationRepository,
  NotificationPreferenceRepository,
  HttpNotificationPublisher,
  NoOpNotificationPublisher,
} from "@invoiceprocessor/notifications";

import type { EmailSenderPort } from "@invoiceprocessor/mailer";
import { BrevoEmailSender, ConsoleEmailSender } from "@invoiceprocessor/mailer";

// ---------------------------------------------------------------------------
// Container type
// ---------------------------------------------------------------------------

export interface AdminContainer {
  platformAdmin: PlatformAdminRepository;
  organization: OrganizationAdminRepository;
  user: UserAdminRepository;
  subscription: SubscriptionAdminRepository;
  platformSettings: PlatformSettingsRepository;
  stats: StatsRepository;
  contactRequest: ContactRequestRepository;
}

export interface ServiceContainer {
  db: SupabaseClientManager;
  admin: AdminContainer;
  orgFieldService: OrgCanonicalFieldService;
  orgMappingService: OrgTermMappingService;
  orgCategoryService: OrgCategoryService;
  orgSettingsService: OrgNormalizationSettingsService;
  orgRecommendationService: OrgRecommendationService;
  orgSectionService: OrgSectionService;
  systemConfigService: SystemConfigService;
  systemRecommendationService: SystemRecommendationService;
  correctionDetectionService: CorrectionDetectionService;
  formatOptionsService: FormatOptionsService;
  notificationService: NotificationService;
  emailSender: EmailSenderPort;
}

// ---------------------------------------------------------------------------
// Build container from env
// ---------------------------------------------------------------------------

function createContainerFromEnv(): ServiceContainer {
  const supabaseUrl = process.env.SUPABASE_URL ?? "";
  const supabaseKey = process.env.SUPABASE_SECRET_KEY ?? "";
  if (!supabaseUrl || !supabaseKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY are required");
  }

  const db = new SupabaseClientManager(supabaseUrl, supabaseKey);

  // -- Admin repos --
  const platformAdmin = new PlatformAdminRepository(db);
  const organization = new OrganizationAdminRepository(db);
  const user = new UserAdminRepository(db);
  const subscription = new SubscriptionAdminRepository(db);
  const platformSettings = new PlatformSettingsRepository(db);
  const stats = new StatsRepository(db);
  const contactRequest = new ContactRequestRepository(db);

  // -- Org repos --
  const orgFieldRepo = new OrgCanonicalFieldRepository(db);
  const orgCatRepo = new OrgCategoryRepository(db);
  const orgRuleRepo = new OrgCategoryRuleRepository(db);
  const orgCatRecRepo = new OrgCategoryRecommendationRepository(db);
  const orgSettingsRepo = new OrgNormalizationSettingsRepository(db);
  const orgMappingRepo = new OrgTermMappingRepository(db);
  const orgTermRecRepo = new OrgTermRecommendationRepository(db);
  const orgSectionRepo = new OrgSectionRepository(db);

  // -- System repos --
  const sysFieldRepo = new SystemCanonicalFieldRepository(db);
  const sysCatRepo = new SystemCategoryRepository(db);
  const sysRuleRepo = new SystemCategoryRuleRepository(db);
  const sysCatRecRepo = new SystemCategoryRecommendationRepository(db);
  const sysSettingsRepo = new SystemNormalizationSettingsRepository(db);
  const sysMappingRepo = new SystemTermMappingRepository(db);
  const sysTermRecRepo = new SystemTermRecommendationRepository(db);

  // -- Format options repo --
  const formatOptionsRepo = new FormatOptionsRepository(db);

  // -- Services --
  const orgSectionService = new OrgSectionService(orgSectionRepo);
  const orgFieldService = new OrgCanonicalFieldService(orgFieldRepo, sysFieldRepo, {
    sectionService: orgSectionService,
  });
  const orgCategoryService = new OrgCategoryService(orgCatRepo, orgRuleRepo, sysCatRepo);
  const orgSettingsService = new OrgNormalizationSettingsService(orgSettingsRepo);
  const orgRecommendationService = new OrgRecommendationService(orgTermRecRepo, orgCatRecRepo);
  const orgMappingService = new OrgTermMappingService(orgMappingRepo, orgFieldService);
  const systemConfigService = new SystemConfigService(
    sysFieldRepo, sysMappingRepo, sysCatRepo, sysRuleRepo, sysSettingsRepo,
  );
  const systemRecommendationService = new SystemRecommendationService(sysTermRecRepo, sysCatRecRepo);
  const correctionDetectionService = new CorrectionDetectionService(orgRecommendationService);
  const formatOptionsService = new FormatOptionsService(formatOptionsRepo);

  // -- Notifications --
  const activityEventRepo = new ActivityEventRepository(db);
  const userNotificationRepo = new UserNotificationRepository(db);
  const adminNotificationRepo = new AdminNotificationRepository(db);
  const notificationPreferenceRepo = new NotificationPreferenceRepository(db);

  const queueRunnerUrl = process.env.QUEUE_RUNNER_URL ?? "";
  const publisher = queueRunnerUrl
    ? new HttpNotificationPublisher(queueRunnerUrl)
    : new NoOpNotificationPublisher();

  const notificationService = new NotificationService({
    activityEventRepo,
    userNotificationRepo,
    notificationPreferenceRepo,
    adminNotificationRepo,
    publisher,
  });

  // -- Email --
  const brevoApiKey = process.env.BREVO_API_KEY ?? "";
  const emailSender: EmailSenderPort = brevoApiKey
    ? new BrevoEmailSender(
        brevoApiKey,
        process.env.BREVO_SENDER_EMAIL ?? "noreply@openoaisis.com",
        process.env.BREVO_SENDER_NAME ?? "Invoice Intelligence",
      )
    : new ConsoleEmailSender();

  return {
    db,
    admin: { platformAdmin, organization, user, subscription, platformSettings, stats, contactRequest },
    orgFieldService,
    orgMappingService,
    orgCategoryService,
    orgSettingsService,
    orgRecommendationService,
    orgSectionService,
    systemConfigService,
    systemRecommendationService,
    correctionDetectionService,
    formatOptionsService,
    notificationService,
    emailSender,
  };
}

// ---------------------------------------------------------------------------
// Singleton + middleware
// ---------------------------------------------------------------------------

let _container: ServiceContainer | null = null;

function getContainer(): ServiceContainer {
  if (!_container) {
    _container = createContainerFromEnv();
  }
  return _container;
}

/**
 * Hono middleware that sets the service container on the request context.
 * Use `app.use("*", containerMiddleware)` before routes.
 */
export const containerMiddleware: MiddlewareHandler<InvoiceProcessorEnv> = async (c, next) => {
  c.set("container", getContainer());
  await next();
};
