/**
 * Notification service -- centralizes activity event creation and dispatch.
 *
 * Used by backend-api routes and workers to create activity events.
 * After creating an event, publishes the event ID to Pub/Sub for async dispatch.
 */

import type { ActivityEventInput } from "./types.js";
import type { ActivityEventRepository } from "./repositories/activity-event-repo.js";
import type { UserNotificationRepository } from "./repositories/user-notification-repo.js";
import type { NotificationPreferenceRepository } from "./repositories/notification-preference-repo.js";
import type { AdminNotificationRepository } from "./repositories/admin-notification-repo.js";
import {
  NoOpNotificationPublisher,
  type NotificationPublisherPort,
} from "./publisher.js";

/** Facade for notification operations. */
export class NotificationService {
  private readonly events: ActivityEventRepository;
  private readonly notifications: UserNotificationRepository;
  private readonly preferences: NotificationPreferenceRepository;
  private readonly adminNotifications: AdminNotificationRepository;
  private readonly publisher: NotificationPublisherPort;

  constructor(deps: {
    activityEventRepo: ActivityEventRepository;
    userNotificationRepo: UserNotificationRepository;
    notificationPreferenceRepo: NotificationPreferenceRepository;
    adminNotificationRepo: AdminNotificationRepository;
    publisher?: NotificationPublisherPort;
  }) {
    this.events = deps.activityEventRepo;
    this.notifications = deps.userNotificationRepo;
    this.preferences = deps.notificationPreferenceRepo;
    this.adminNotifications = deps.adminNotificationRepo;
    this.publisher = deps.publisher ?? new NoOpNotificationPublisher();
  }

  // -- Activity Events --

  /**
   * Create an activity event and publish for async dispatch.
   * Returns the event ID, or null if deduplicated.
   */
  async appendActivityEvent(event: ActivityEventInput): Promise<string | null> {
    const eventId = await this.events.append({
      org_id: event.org_id ?? null,
      actor_user_id: event.actor_user_id ?? null,
      event_type: event.event_type,
      category: event.category,
      severity: event.severity,
      resource_type: event.resource_type ?? null,
      resource_id: event.resource_id ?? null,
      notification_policy: event.notification_policy,
      payload: event.payload,
      dedupe_key: event.dedupe_key ?? null,
    });

    if (eventId) {
      // Fire-and-forget publish -- dispatch failure doesn't block event creation.
      // Reconciler will pick up any missed events.
      this.publisher.publish(eventId).catch(() => {
        // Swallow -- reconciler will handle dispatch.
      });
    }

    return eventId;
  }

  /** List activity events for a specific resource (e.g. invoice history). */
  async listEventsForResource(
    orgId: string,
    resourceType: string,
    resourceId: string,
    limit = 50,
  ): Promise<Record<string, unknown>[]> {
    return this.events.listForResource(orgId, resourceType, resourceId, limit);
  }

  // -- User Notifications --

  async listNotifications(
    userId: string,
    options: {
      category?: string | null;
      unreadOnly?: boolean;
      cursor?: string | null;
      limit?: number;
    } = {},
  ): Promise<Record<string, unknown>[]> {
    return this.notifications.listForUser(userId, options);
  }

  async unreadCount(userId: string): Promise<number> {
    return this.notifications.unreadCount(userId);
  }

  async markRead(userId: string, notificationIds: string[]): Promise<void> {
    return this.notifications.markRead(userId, notificationIds);
  }

  async markAllRead(userId: string): Promise<void> {
    return this.notifications.markAllRead(userId);
  }

  async dismiss(userId: string, notificationIds: string[]): Promise<void> {
    return this.notifications.dismiss(userId, notificationIds);
  }

  // -- Preferences --

  async getPreferences(
    userId: string,
    orgId: string,
  ): Promise<Record<string, unknown>[]> {
    return this.preferences.getForUser(userId, orgId);
  }

  async upsertPreference(
    userId: string,
    orgId: string,
    category: string,
    options: {
      inAppEnabled?: boolean | null;
      emailEnabled?: boolean | null;
      minimumSeverity?: string | null;
    } = {},
  ): Promise<Record<string, unknown>> {
    return this.preferences.upsert(userId, orgId, category, options);
  }

  // -- Admin Notifications --

  async listAdminNotifications(
    adminId: string,
    options: {
      category?: string | null;
      unreadOnly?: boolean;
      cursor?: string | null;
      limit?: number;
    } = {},
  ): Promise<Record<string, unknown>[]> {
    return this.adminNotifications.listForAdmin(adminId, options);
  }

  async adminUnreadCount(adminId: string): Promise<number> {
    return this.adminNotifications.unreadCount(adminId);
  }

  async adminMarkRead(
    adminId: string,
    notificationIds: string[],
  ): Promise<void> {
    return this.adminNotifications.markRead(adminId, notificationIds);
  }

  async adminMarkAllRead(adminId: string): Promise<void> {
    return this.adminNotifications.markAllRead(adminId);
  }

  async adminDismiss(
    adminId: string,
    notificationIds: string[],
  ): Promise<void> {
    return this.adminNotifications.dismiss(adminId, notificationIds);
  }
}
