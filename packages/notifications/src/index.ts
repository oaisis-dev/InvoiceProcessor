// Types
export {
  ActivityEventType,
  NotificationCategory,
  NotificationSeverity,
  NotificationPolicy,
  NotificationStatus,
  DeliveryStatus,
} from "./types.js";
export type { ActivityEventInput } from "./types.js";

// Repositories
export { ActivityEventRepository } from "./repositories/activity-event-repo.js";
export { UserNotificationRepository } from "./repositories/user-notification-repo.js";
export { AdminNotificationRepository } from "./repositories/admin-notification-repo.js";
export { DeliveryRepository } from "./repositories/delivery-repo.js";
export { NotificationPreferenceRepository } from "./repositories/notification-preference-repo.js";

// Service
export { NotificationService } from "./service.js";

// Publisher
export type { NotificationPublisherPort } from "./publisher.js";
export {
  PubSubNotificationPublisher,
  HttpNotificationPublisher,
  NoOpNotificationPublisher,
} from "./publisher.js";

// Mailer (re-exported from @invoiceprocessor/mailer)
export type { EmailMessage, EmailSendResult, EmailSenderPort } from "@invoiceprocessor/mailer";
export { BrevoEmailSender, ConsoleEmailSender } from "@invoiceprocessor/mailer";
