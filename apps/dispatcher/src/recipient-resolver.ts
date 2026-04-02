/**
 * Recipient resolution -- determines who should receive a notification.
 *
 * Queries users / platform_admins tables based on event type, notification
 * policy, and workspace type.
 */

import {
  NotificationPolicy,
  type ActivityEvent,
  type AdminRecipientInfo,
  type RecipientInfo,
  type SupabaseClient,
} from "./models.ts";

export class RecipientResolver {
  constructor(private readonly db: SupabaseClient) {}

  /** Resolve org-level recipients for an activity event. */
  async resolve(event: ActivityEvent): Promise<RecipientInfo[]> {
    const policy = event.notification_policy;
    const orgId = event.org_id;

    if (policy === NotificationPolicy.none) return [];
    if (policy === NotificationPolicy.platform_admins || !orgId) return [];
    if (policy === NotificationPolicy.actor_only)
      return this.resolveActorOnly(event);
    if (policy === NotificationPolicy.uploader_or_managers)
      return this.resolveUploaderOrManagers(event);
    if (policy === NotificationPolicy.owners_only)
      return this.resolveOwners(orgId);
    if (policy === NotificationPolicy.owners_and_affected)
      return this.resolveOwnersAndAffected(event, orgId);
    if (policy === NotificationPolicy.standard)
      return this.resolveAllActive(orgId);

    console.warn(`Unknown notification policy: ${policy}`);
    return [];
  }

  /** Resolve platform admin recipients for platform-level events. */
  async resolveAdmins(event: ActivityEvent): Promise<AdminRecipientInfo[]> {
    if (event.notification_policy !== NotificationPolicy.platform_admins)
      return [];

    const { data } = (await this.db
      .from("platform_admins")
      .select("id, email, display_name")
      .eq("is_active", true)) as { data: Record<string, unknown>[] | null };

    return (data ?? []).map((row) => ({
      admin_id: row.id as string,
      email: row.email as string,
      display_name: (row.display_name as string) ?? undefined,
    }));
  }

  // -- Private resolution strategies --

  private async resolveActorOnly(
    event: ActivityEvent,
  ): Promise<RecipientInfo[]> {
    const actorId = event.actor_user_id;
    if (!actorId) return [];
    return this.getUsersByIds([actorId]);
  }

  private async resolveUploaderOrManagers(
    event: ActivityEvent,
  ): Promise<RecipientInfo[]> {
    const orgId = event.org_id!;
    const payload = event.payload ?? {};
    const uploadedBy = payload.uploaded_by_user_id as string | undefined;

    if (uploadedBy) {
      const users = await this.getUsersByIds([uploadedBy]);
      if (users.length > 0) return users;
    }

    return this.getOrgUsersByRole(orgId, ["admin", "manager"]);
  }

  private async resolveOwners(orgId: string): Promise<RecipientInfo[]> {
    return this.getOrgUsersByRole(orgId, ["admin"]);
  }

  private async resolveOwnersAndAffected(
    event: ActivityEvent,
    orgId: string,
  ): Promise<RecipientInfo[]> {
    const admins = await this.getOrgUsersByRole(orgId, ["admin"]);
    const adminIds = new Set(admins.map((u) => u.user_id));

    const payload = event.payload ?? {};
    const affectedId = payload.affected_user_id as string | undefined;
    if (affectedId && !adminIds.has(affectedId)) {
      const affected = await this.getUsersByIds([affectedId]);
      admins.push(...affected);
    }

    return admins;
  }

  private async resolveAllActive(orgId: string): Promise<RecipientInfo[]> {
    const { data } = (await this.db
      .from("users")
      .select("id, external_id, email, display_name, role")
      .eq("org_id", orgId)
      .eq("is_active", true)) as { data: Record<string, unknown>[] | null };

    return (data ?? []).map(rowToRecipient);
  }

  // -- Helpers --

  private async getUsersByIds(userIds: string[]): Promise<RecipientInfo[]> {
    const { data } = (await this.db
      .from("users")
      .select("id, external_id, email, display_name, role")
      .in("id", userIds)
      .eq("is_active", true)) as { data: Record<string, unknown>[] | null };

    return (data ?? []).map(rowToRecipient);
  }

  private async getOrgUsersByRole(
    orgId: string,
    roles: string[],
  ): Promise<RecipientInfo[]> {
    const { data } = (await this.db
      .from("users")
      .select("id, external_id, email, display_name, role")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .in("role", roles)) as { data: Record<string, unknown>[] | null };

    return (data ?? []).map(rowToRecipient);
  }
}

function rowToRecipient(row: Record<string, unknown>): RecipientInfo {
  return {
    user_id: row.id as string,
    external_id: row.external_id as string,
    email: row.email as string,
    display_name: (row.display_name as string) ?? undefined,
    role: (row.role as string) ?? "staff",
  };
}
