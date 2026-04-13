/**
 * Bootstrap — wires DispatchDeps from environment variables.
 *
 * Called once at startup from index.ts. Constructs:
 *   - Supabase client
 *   - Repo adapters (wrap @invoiceprocessor/notifications repos)
 *   - Recipient resolver, preference filter, cooldown checker
 *   - Email sender (Brevo or Console based on EMAIL_PROVIDER)
 */

import {
  BrevoEmailSender,
  ConsoleEmailSender,
  type EmailSenderPort,
} from "@invoiceprocessor/mailer";
import {
  ActivityEventRepository,
  AdminNotificationRepository,
  DeliveryRepository,
  UserNotificationRepository,
} from "@invoiceprocessor/notifications";
import { SupabaseClientManager } from "@invoiceprocessor/shared";
import { CooldownChecker } from "./cooldown.ts";
import type {
  ActivityEventRepo,
  DeliveryRepo,
  DispatchDeps,
} from "./dispatch-event.ts";
import type {
  ActivityEvent,
  SupabaseClient as DispatcherSupabaseClient,
} from "./models.ts";
import { PreferenceFilter } from "./preference-filter.ts";
import { RecipientResolver } from "./recipient-resolver.ts";

function requireEnv(name: string): string {
  const val = process.env[name];
  if (!val) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return val;
}

/** Adapter: wraps notifications ActivityEventRepository to match dispatcher's ActivityEventRepo. */
function adaptActivityEventRepo(
  inner: ActivityEventRepository,
): ActivityEventRepo {
  return {
    async getById(id) {
      const row = await inner.getById(id);
      return row ? (row as unknown as ActivityEvent) : null;
    },
    claimPending: (id) => inner.claimPending(id),
    markDispatched: (id) => inner.markDispatched(id),
    markSkipped: (id) => inner.markSkipped(id),
    markFailed: (id, err) => inner.markFailed(id, err),
    async listStale(olderThanMinutes) {
      const rows = await inner.listStale(olderThanMinutes);
      return rows as unknown as ActivityEvent[];
    },
  };
}

/** Adapter: wraps notifications DeliveryRepository to match dispatcher's DeliveryRepo. */
function adaptDeliveryRepo(inner: DeliveryRepository): DeliveryRepo {
  return {
    async insert(params) {
      // Dispatcher passes snake_case keys; convert to camelCase.
      const id = await inner.insert({
        userNotificationId: params.user_notification_id as string | undefined,
        adminNotificationId: params.admin_notification_id as string | undefined,
        provider: params.provider as string,
      });
      return id;
    },
    markSent: (id, providerMessageId) =>
      inner.markSent(id, providerMessageId ?? null),
    markFailed: (id, err) => inner.markFailed(id, err),
    async listRetriable(maxRetries, maxAgeHours, limit) {
      return inner.listRetriable({ maxRetries, maxAgeHours, limit });
    },
  };
}

/** Build a DispatchDeps wiring from environment variables. */
export function buildDispatchDeps(): DispatchDeps {
  const supabaseUrl = requireEnv("SUPABASE_URL");
  const supabaseKey = requireEnv("SUPABASE_SECRET_KEY");
  const appUrl = process.env.APP_URL ?? "";
  const emailProvider = (process.env.EMAIL_PROVIDER ?? "console").toLowerCase();

  // Real Supabase client (via SupabaseClientManager wrapper used by notifications repos).
  const clientManager = new SupabaseClientManager(supabaseUrl, supabaseKey);
  const rawClient = clientManager.client;

  // The real supabase-js client satisfies our minimal SupabaseClient interface structurally.
  const db = rawClient as unknown as DispatcherSupabaseClient;

  // Repo adapters — wrap @invoiceprocessor/notifications repos.
  const eventRepo = adaptActivityEventRepo(
    new ActivityEventRepository(clientManager),
  );
  const userNotifRepo = new UserNotificationRepository(clientManager);
  const adminNotifRepo = new AdminNotificationRepository(clientManager);
  const deliveryRepo = adaptDeliveryRepo(new DeliveryRepository(clientManager));

  // Services that take the minimal SupabaseClient directly.
  const resolver = new RecipientResolver(db);
  const prefFilter = new PreferenceFilter(db);
  const cooldown = new CooldownChecker(db);

  // Email sender — console for local/staging, Brevo for prod.
  let emailSender: EmailSenderPort;
  if (emailProvider === "brevo") {
    emailSender = new BrevoEmailSender(
      requireEnv("BREVO_API_KEY"),
      requireEnv("BREVO_SENDER_EMAIL"),
      process.env.BREVO_SENDER_NAME ?? "Invoice Intelligence",
    );
  } else {
    emailSender = new ConsoleEmailSender();
  }

  return {
    eventRepo,
    userNotifRepo,
    adminNotifRepo,
    deliveryRepo,
    resolver,
    prefFilter,
    cooldown,
    emailSender,
    appUrl,
    db,
  };
}
