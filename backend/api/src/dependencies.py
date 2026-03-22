"""Dependency injection wiring — creates repos and services from env config."""

from __future__ import annotations

import os
from dataclasses import dataclass

from mailer.console_sender import ConsoleEmailSender
from mailer.port import EmailSenderPort
from notifications.repositories.activity_event_repo import ActivityEventRepository
from notifications.repositories.admin_notification_repo import AdminNotificationRepository
from notifications.repositories.notification_preference_repo import (
    NotificationPreferenceRepository,
)
from notifications.repositories.user_notification_repo import UserNotificationRepository
from notifications.service import NotificationService
from shared.db import SupabaseClientManager
from shared.repositories.contact_request_repo import ContactRequestRepository
from shared.repositories.format_options_repo import FormatOptionsRepository
from shared.repositories.org_canonical_field_repo import OrgCanonicalFieldRepository
from shared.repositories.org_category_recommendation_repo import (
    OrgCategoryRecommendationRepository,
)
from shared.repositories.org_category_repo import OrgCategoryRepository
from shared.repositories.org_category_rule_repo import OrgCategoryRuleRepository
from shared.repositories.org_normalization_settings_repo import (
    OrgNormalizationSettingsRepository,
)
from shared.repositories.org_term_mapping_repo import OrgTermMappingRepository
from shared.repositories.org_term_recommendation_repo import (
    OrgTermRecommendationRepository,
)
from shared.repositories.organization_admin_repo import OrganizationAdminRepository
from shared.repositories.platform_admin_repo import PlatformAdminRepository
from shared.repositories.platform_settings_repo import PlatformSettingsRepository
from shared.repositories.stats_repo import StatsRepository
from shared.repositories.subscription_admin_repo import SubscriptionAdminRepository
from shared.repositories.system_canonical_field_repo import (
    SystemCanonicalFieldRepository,
)
from shared.repositories.system_category_recommendation_repo import (
    SystemCategoryRecommendationRepository,
)
from shared.repositories.system_category_repo import SystemCategoryRepository
from shared.repositories.system_category_rule_repo import SystemCategoryRuleRepository
from shared.repositories.system_normalization_settings_repo import (
    SystemNormalizationSettingsRepository,
)
from shared.repositories.system_term_mapping_repo import SystemTermMappingRepository
from shared.repositories.system_term_recommendation_repo import (
    SystemTermRecommendationRepository,
)
from shared.repositories.user_admin_repo import UserAdminRepository
from shared.repositories.value_type_repo import ValueTypeRepository
from shared.services.correction_detection_service import CorrectionDetectionService
from shared.services.format_options_service import FormatOptionsService
from shared.services.org_canonical_field_service import OrgCanonicalFieldService
from shared.services.org_category_service import OrgCategoryService
from shared.services.org_normalization_settings_service import (
    OrgNormalizationSettingsService,
)
from shared.services.org_recommendation_service import OrgRecommendationService
from shared.services.org_term_mapping_service import OrgTermMappingService
from shared.services.system_config_service import SystemConfigService
from shared.services.system_recommendation_service import SystemRecommendationService


def _bump_config_version(db: SupabaseClientManager):
    """Return a callable that atomically increments normalization_config_version.

    Uses a Postgres function (migration 0032) to avoid read-then-write race conditions.
    """

    def bump(org_id: str) -> None:
        db.client.rpc(
            "increment_normalization_config_version",
            {"p_org_id": org_id},
        ).execute()

    return bump


@dataclass
class AdminContainer:
    """Holds admin-specific repositories."""

    platform_admin: PlatformAdminRepository
    organization: OrganizationAdminRepository
    user: UserAdminRepository
    subscription: SubscriptionAdminRepository
    platform_settings: PlatformSettingsRepository
    stats: StatsRepository
    contact_request: ContactRequestRepository


@dataclass
class ServiceContainer:
    """Holds all wired service instances for the application lifetime."""

    # DB manager (needed by auth for permission loading)
    db: SupabaseClientManager

    # Admin repos
    admin: AdminContainer

    # Services
    org_field_service: OrgCanonicalFieldService
    org_mapping_service: OrgTermMappingService
    org_category_service: OrgCategoryService
    org_settings_service: OrgNormalizationSettingsService
    org_recommendation_service: OrgRecommendationService
    system_config_service: SystemConfigService
    system_recommendation_service: SystemRecommendationService
    correction_detection_service: CorrectionDetectionService
    format_options_service: FormatOptionsService
    notification_service: NotificationService
    email_sender: EmailSenderPort

    @classmethod
    def from_env(cls) -> ServiceContainer:
        """Wire everything from environment variables."""
        url = os.environ["SUPABASE_URL"]
        key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
        db = SupabaseClientManager(url, key)

        bump = _bump_config_version(db)

        # Repos
        org_field_repo = OrgCanonicalFieldRepository(db)
        org_mapping_repo = OrgTermMappingRepository(db)
        org_category_repo = OrgCategoryRepository(db)
        org_rule_repo = OrgCategoryRuleRepository(db)
        org_settings_repo = OrgNormalizationSettingsRepository(db)
        org_term_rec_repo = OrgTermRecommendationRepository(db)
        org_cat_rec_repo = OrgCategoryRecommendationRepository(db)

        sys_field_repo = SystemCanonicalFieldRepository(db)
        sys_mapping_repo = SystemTermMappingRepository(db)
        sys_category_repo = SystemCategoryRepository(db)
        sys_rule_repo = SystemCategoryRuleRepository(db)
        sys_settings_repo = SystemNormalizationSettingsRepository(db)
        sys_term_rec_repo = SystemTermRecommendationRepository(db)
        sys_cat_rec_repo = SystemCategoryRecommendationRepository(db)

        format_repo = FormatOptionsRepository(db)
        value_type_repo = ValueTypeRepository(db)  # noqa: F841

        # Admin repos
        admin_container = AdminContainer(
            platform_admin=PlatformAdminRepository(db),
            organization=OrganizationAdminRepository(db),
            user=UserAdminRepository(db),
            subscription=SubscriptionAdminRepository(db),
            platform_settings=PlatformSettingsRepository(db),
            stats=StatsRepository(db),
            contact_request=ContactRequestRepository(db),
        )

        # Services
        org_field_svc = OrgCanonicalFieldService(
            org_field_repo, sys_field_repo, bump_config_version=bump
        )
        org_mapping_svc = OrgTermMappingService(
            org_mapping_repo, org_field_svc, bump_config_version=bump
        )
        org_category_svc = OrgCategoryService(
            org_category_repo, org_rule_repo, sys_category_repo, bump_config_version=bump
        )
        org_settings_svc = OrgNormalizationSettingsService(
            org_settings_repo, bump_config_version=bump
        )
        org_rec_svc = OrgRecommendationService(org_term_rec_repo, org_cat_rec_repo)
        sys_config_svc = SystemConfigService(
            sys_field_repo, sys_mapping_repo, sys_category_repo, sys_rule_repo, sys_settings_repo
        )
        sys_rec_svc = SystemRecommendationService(sys_term_rec_repo, sys_cat_rec_repo)
        correction_svc = CorrectionDetectionService(org_rec_svc)
        format_svc = FormatOptionsService(format_repo)

        # Notification repos + service
        activity_event_repo = ActivityEventRepository(db)
        user_notification_repo = UserNotificationRepository(db)
        notification_preference_repo = NotificationPreferenceRepository(db)
        admin_notification_repo = AdminNotificationRepository(db)
        notification_svc = NotificationService(
            activity_event_repo,
            user_notification_repo,
            notification_preference_repo,
            admin_notification_repo,
        )

        # Email sender (same pattern as dispatcher)
        email_provider = os.environ.get("EMAIL_PROVIDER", "console")
        email_sender: EmailSenderPort
        if email_provider == "brevo":
            from mailer.brevo_sender import BrevoEmailSender

            email_sender = BrevoEmailSender(
                api_key=os.environ["BREVO_API_KEY"],
                sender_email=os.environ["BREVO_SENDER_EMAIL"],
                sender_name=os.environ.get("BREVO_SENDER_NAME", "Invoice Intelligence"),
            )
        else:
            email_sender = ConsoleEmailSender()

        return cls(
            db=db,
            admin=admin_container,
            org_field_service=org_field_svc,
            org_mapping_service=org_mapping_svc,
            org_category_service=org_category_svc,
            org_settings_service=org_settings_svc,
            org_recommendation_service=org_rec_svc,
            system_config_service=sys_config_svc,
            system_recommendation_service=sys_rec_svc,
            correction_detection_service=correction_svc,
            format_options_service=format_svc,
            notification_service=notification_svc,
            email_sender=email_sender,
        )
