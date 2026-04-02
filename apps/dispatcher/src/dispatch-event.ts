/**
 * Core dispatch logic -- fan-out a single activity event into notifications
 * and emails.
 *
 * Full flow: CAS claim -> cooldown -> resolve recipients -> filter preferences
 * -> render templates -> insert notifications -> send emails.
 */

import type { CooldownChecker } from "./cooldown.ts";
import {
  NotificationPolicy,
  type ActivityEvent,
  type AdminRecipientInfo,
  type RecipientInfo,
  type SupabaseClient,
} from "./models.ts";
import type { PreferenceFilter } from "./preference-filter.ts";
import type { RecipientResolver } from "./recipient-resolver.ts";
import { renderEmail, renderInApp, wrapHtml } from "./template-renderer.ts";

export interface ActivityEventRepo {
  getById(id: string): Promise<ActivityEvent | null>;
  claimPending(id: string): Promise<boolean>;
  markDispatched(id: string): Promise<void>;
  markSkipped(id: string): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
  listStale(olderThanMinutes: number): Promise<ActivityEvent[]>;
}

export interface UserNotificationRepo {
  insertBatch(rows: Record<string, unknown>[]): Promise<void>;
  findIdByEventAndUser(
    eventId: string,
    userId: string,
  ): Promise<string | null>;
  getById(id: string): Promise<Record<string, unknown> | null>;
}

export interface AdminNotificationRepo {
  insertBatch(rows: Record<string, unknown>[]): Promise<void>;
  findIdByEventAndAdmin(
    eventId: string,
    adminId: string,
  ): Promise<string | null>;
  getById(id: string): Promise<Record<string, unknown> | null>;
}

export interface DeliveryRepo {
  insert(params: Record<string, unknown>): Promise<string | null>;
  markSent(id: string, providerMessageId?: string | null): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
  listRetriable(
    maxRetries: number,
    maxAgeHours: number,
    limit: number,
  ): Promise<Record<string, unknown>[]>;
}

export interface EmailMessage {
  to_email: string;
  to_name?: string;
  subject: string;
  html_content: string;
}

export interface EmailSendResult {
  provider_message_id?: string;
}

export interface EmailSender {
  name: string;
  send(msg: EmailMessage): Promise<EmailSendResult>;
}


export interface DispatchDeps {
  eventRepo: ActivityEventRepo;
  userNotifRepo: UserNotificationRepo;
  adminNotifRepo: AdminNotificationRepo;
  deliveryRepo: DeliveryRepo;
  resolver: RecipientResolver;
  prefFilter: PreferenceFilter;
  cooldown: CooldownChecker;
  emailSender: EmailSender;
  appUrl: string;
  db: SupabaseClient;
}

export async function dispatchEvent(
  deps: DispatchDeps,
  eventId: string,
): Promise<void> {
  const start = performance.now();
  const {
    eventRepo,
    userNotifRepo,
    adminNotifRepo,
    deliveryRepo,
    resolver,
    prefFilter,
    cooldown,
    emailSender,
    appUrl,
  } = deps;

  // 1. Fetch event
  const event = await eventRepo.getById(eventId);
  if (!event) {
    console.warn(`dispatch.event_not_found event_id=${eventId}`);
    return;
  }

  // 2. CAS claim
  if (!(await eventRepo.claimPending(eventId))) {
    console.info(`dispatch.already_claimed event_id=${eventId}`);
    return;
  }

  let eventType = "";
  try {
    eventType = event.event_type;
    const category = event.category;
    const severity = event.severity;
    const orgId = event.org_id;
    const resourceId = event.resource_id;
    const payload = (event.payload ?? {}) as Record<string, unknown>;
    const policy = event.notification_policy;

    // 3. Audit-only events (none policy)
    if (policy === NotificationPolicy.none) {
      await eventRepo.markSkipped(eventId);
      console.info(
        `dispatch.audit_only event_id=${eventId} event_type=${eventType}`,
      );
      return;
    }

    // 4. Cooldown check
    if (await cooldown.shouldSuppress(event)) {
      await eventRepo.markSkipped(eventId);
      console.info(
        `dispatch.cooldown_suppressed event_id=${eventId} event_type=${eventType} resource_id=${resourceId}`,
      );
      return;
    }

    let inappCount = 0;
    let emailCount = 0;
    let emailErrors = 0;

    if (policy === NotificationPolicy.platform_admins) {
      // Platform admin notifications
      const admins = await resolver.resolveAdmins(event);
      if (admins.length > 0) {
        await insertAdminNotifications(
          adminNotifRepo,
          eventId,
          admins,
          eventType,
          category,
          severity,
          payload,
          event.resource_type,
          resourceId,
        );
        inappCount = admins.length;

        const [sent, errors] = await sendAdminEmailsTracked(
          emailSender,
          deliveryRepo,
          adminNotifRepo,
          admins,
          eventId,
          eventType,
          category,
          payload,
          event.resource_type,
          resourceId,
          appUrl,
        );
        emailCount = sent;
        emailErrors = errors;
      }
    } else {
      // Org-level user notifications
      const recipients = await resolver.resolve(event);
      if (recipients.length > 0 && orgId) {
        // Filter for in-app
        const inappRecipients = await prefFilter.filterForInApp(
          recipients,
          orgId,
          category,
          severity,
        );
        if (inappRecipients.length > 0) {
          await insertUserNotifications(
            userNotifRepo,
            eventId,
            orgId,
            inappRecipients,
            eventType,
            category,
            severity,
            payload,
            event.resource_type,
            resourceId,
          );
          inappCount = inappRecipients.length;
        }

        // Filter for email
        const emailRecipients = await prefFilter.filterForEmail(
          recipients,
          orgId,
          category,
          severity,
        );
        if (emailRecipients.length > 0) {
          const [sent, errors] = await sendUserEmailsTracked(
            emailSender,
            deliveryRepo,
            userNotifRepo,
            emailRecipients,
            eventId,
            eventType,
            category,
            payload,
            event.resource_type,
            resourceId,
            appUrl,
          );
          emailCount = sent;
          emailErrors = errors;
        }
      }
    }

    await eventRepo.markDispatched(eventId);
    const elapsedMs = Math.round(performance.now() - start);
    console.info(
      `dispatch.success event_id=${eventId} event_type=${eventType} category=${category} severity=${severity} inapp_count=${inappCount} email_count=${emailCount} email_errors=${emailErrors} elapsed_ms=${elapsedMs}`,
    );
  } catch (err) {
    const errorMsg = String(err).slice(0, 500);
    await eventRepo.markFailed(eventId, errorMsg);
    const elapsedMs = Math.round(performance.now() - start);
    console.error(
      `dispatch.failed event_id=${eventId} event_type=${eventType} error=${errorMsg} elapsed_ms=${elapsedMs}`,
    );
    throw err;
  }
}

async function insertUserNotifications(
  repo: UserNotificationRepo,
  eventId: string,
  orgId: string,
  recipients: RecipientInfo[],
  eventType: string,
  category: string,
  severity: string,
  payload: Record<string, unknown>,
  resourceType?: string,
  resourceId?: string,
): Promise<void> {
  const rendered = renderInApp(
    eventType,
    payload,
    resourceType,
    resourceId,
    category,
  );
  const rows = recipients.map((r) => ({
    activity_event_id: eventId,
    org_id: orgId,
    recipient_user_id: r.user_id,
    recipient_external_id: r.external_id,
    category,
    severity,
    title: rendered.title,
    body: rendered.body,
    cta_url: rendered.cta_url,
    resource_type: resourceType,
    resource_id: resourceId,
  }));
  await repo.insertBatch(rows);
}

async function insertAdminNotifications(
  repo: AdminNotificationRepo,
  eventId: string,
  admins: AdminRecipientInfo[],
  eventType: string,
  category: string,
  severity: string,
  payload: Record<string, unknown>,
  resourceType?: string,
  resourceId?: string,
): Promise<void> {
  const rendered = renderInApp(
    eventType,
    payload,
    resourceType,
    resourceId,
    category,
  );
  const rows = admins.map((a) => ({
    activity_event_id: eventId,
    admin_id: a.admin_id,
    category,
    severity,
    title: rendered.title,
    body: rendered.body,
    cta_url: rendered.cta_url,
  }));
  await repo.insertBatch(rows);
}

async function sendUserEmailsTracked(
  sender: EmailSender,
  deliveryRepo: DeliveryRepo,
  notifRepo: UserNotificationRepo,
  recipients: RecipientInfo[],
  eventId: string,
  eventType: string,
  category: string,
  payload: Record<string, unknown>,
  resourceType?: string,
  resourceId?: string,
  appUrl = "",
): Promise<[sent: number, errors: number]> {
  const rendered = renderEmail(
    eventType,
    payload,
    resourceType,
    resourceId,
    category,
    appUrl,
  );
  let sent = 0;
  let errors = 0;

  for (const r of recipients) {
    const notifId = await notifRepo.findIdByEventAndUser(eventId, r.user_id);
    let deliveryId: string | null = null;

    if (notifId) {
      try {
        deliveryId = await deliveryRepo.insert({
          user_notification_id: notifId,
          provider: sender.name,
        });
      } catch (err) {
        console.warn(
          `dispatch.delivery_insert_failed user=${r.user_id} error=${err}`,
        );
      }
    }

    try {
      const result = await sender.send({
        to_email: r.email,
        to_name: r.display_name,
        subject: rendered.subject,
        html_content: rendered.html_body,
      });
      if (deliveryId) {
        await deliveryRepo.markSent(
          deliveryId,
          result.provider_message_id ?? null,
        );
      }
      sent++;
    } catch (err) {
      console.error(`dispatch.email_failed recipient=${r.email} error=${err}`);
      if (deliveryId) {
        await deliveryRepo.markFailed(deliveryId, String(err).slice(0, 500));
      }
      errors++;
    }
  }

  return [sent, errors];
}

async function sendAdminEmailsTracked(
  sender: EmailSender,
  deliveryRepo: DeliveryRepo,
  notifRepo: AdminNotificationRepo,
  admins: AdminRecipientInfo[],
  eventId: string,
  eventType: string,
  category: string,
  payload: Record<string, unknown>,
  resourceType?: string,
  resourceId?: string,
  appUrl = "",
): Promise<[sent: number, errors: number]> {
  const rendered = renderEmail(
    eventType,
    payload,
    resourceType,
    resourceId,
    category,
    appUrl,
  );
  let sent = 0;
  let errors = 0;

  for (const a of admins) {
    const notifId = await notifRepo.findIdByEventAndAdmin(
      eventId,
      a.admin_id,
    );
    let deliveryId: string | null = null;

    if (notifId) {
      try {
        deliveryId = await deliveryRepo.insert({
          admin_notification_id: notifId,
          provider: sender.name,
        });
      } catch (err) {
        console.warn(
          `dispatch.delivery_insert_failed admin=${a.admin_id} error=${err}`,
        );
      }
    }

    try {
      const result = await sender.send({
        to_email: a.email,
        to_name: a.display_name,
        subject: rendered.subject,
        html_content: rendered.html_body,
      });
      if (deliveryId) {
        await deliveryRepo.markSent(
          deliveryId,
          result.provider_message_id ?? null,
        );
      }
      sent++;
    } catch (err) {
      console.error(
        `dispatch.admin_email_failed recipient=${a.email} error=${err}`,
      );
      if (deliveryId) {
        await deliveryRepo.markFailed(deliveryId, String(err).slice(0, 500));
      }
      errors++;
    }
  }

  return [sent, errors];
}

export async function loadNotificationForDelivery(
  deps: DispatchDeps,
  delivery: Record<string, unknown>,
): Promise<{
  email: string;
  display_name?: string;
  subject: string;
  html_content: string;
} | null> {
  const { userNotifRepo, adminNotifRepo, db, appUrl } = deps;

  const userNotifId = delivery.user_notification_id as string | undefined;
  const adminNotifId = delivery.admin_notification_id as string | undefined;

  if (userNotifId) {
    const notif = await userNotifRepo.getById(userNotifId);
    if (!notif) return null;
    const user = await loadUserEmail(db, notif.recipient_user_id as string);
    if (!user) return null;
    return {
      email: user.email as string,
      display_name: user.display_name as string | undefined,
      subject: `[Invoice Intelligence] ${notif.title}`,
      html_content: wrapHtml(
        notif.title as string,
        (notif.body as string) ?? "",
        notif.cta_url as string | undefined,
        appUrl,
      ),
    };
  }

  if (adminNotifId) {
    const notif = await adminNotifRepo.getById(adminNotifId);
    if (!notif) return null;
    const admin = await loadAdminEmail(db, notif.admin_id as string);
    if (!admin) return null;
    return {
      email: admin.email as string,
      display_name: admin.display_name as string | undefined,
      subject: `[Invoice Intelligence] ${notif.title}`,
      html_content: wrapHtml(
        notif.title as string,
        (notif.body as string) ?? "",
        notif.cta_url as string | undefined,
        appUrl,
      ),
    };
  }

  return null;
}

async function loadUserEmail(
  db: SupabaseClient,
  userId: string,
): Promise<Record<string, unknown> | null> {
  const { data } = await db
    .from("users")
    .select("email, display_name")
    .eq("id", userId)
    .maybeSingle();
  return data;
}

async function loadAdminEmail(
  db: SupabaseClient,
  adminId: string,
): Promise<Record<string, unknown> | null> {
  const { data } = await db
    .from("platform_admins")
    .select("email, display_name")
    .eq("id", adminId)
    .maybeSingle();
  return data;
}

