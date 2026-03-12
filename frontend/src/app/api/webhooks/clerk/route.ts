import { verifyWebhook } from "@clerk/backend/webhooks";
import { clerkClient } from "@clerk/nextjs/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { provisionNewAccount } from "@/lib/provisioning";
import { type NextRequest, NextResponse } from "next/server";

type ClerkEnv = "dev" | "prod";

type VerifiedWebhook = {
  evt: Awaited<ReturnType<typeof verifyWebhook>>;
  env: ClerkEnv;
};

function getWebhookSecrets() {
  const devSecret = process.env.CLERK_WEBHOOK_SIGNING_SECRET_DEV;
  const prodSecret =
    process.env.CLERK_WEBHOOK_SECRET_PROD ??
    process.env.CLERK_WEBHOOK_SIGNING_SECRET_PROD;
  const legacySecret = process.env.CLERK_WEBHOOK_SIGNING_SECRET;
  const legacyEnv = process.env.CLERK_WEBHOOK_DEFAULT_ENV === "prod" ? "prod" : "dev";

  const entries: Array<{ env: ClerkEnv; secret: string }> = [];
  if (devSecret) entries.push({ env: "dev", secret: devSecret });
  if (prodSecret) entries.push({ env: "prod", secret: prodSecret });
  if (legacySecret) entries.push({ env: legacyEnv, secret: legacySecret });

  return entries;
}

async function verifyWebhookWithAnySecret(
  request: NextRequest
): Promise<VerifiedWebhook | null> {
  const secrets = getWebhookSecrets();
  if (secrets.length === 0) return null;

  for (const candidate of secrets) {
    try {
      const evt = await verifyWebhook(request.clone(), {
        signingSecret: candidate.secret,
      });
      return { evt, env: candidate.env };
    } catch {
      // Try the next configured secret.
    }
  }

  return null;
}

export async function POST(request: NextRequest) {
  let verified: VerifiedWebhook | null = null;

  try {
    verified = await verifyWebhookWithAnySecret(request);
    if (!verified) {
      throw new Error("No matching webhook signing secret");
    }
  } catch (err) {
    console.error("Webhook verification failed:", err);
    return NextResponse.json(
      { error: "Webhook verification failed" },
      { status: 400 }
    );
  }

  const { evt, env } = verified;
  const identityColumn = env === "prod" ? "clerk_prod_id" : "clerk_dev_id";
  const supabase = createAdminClient();

  try {
    switch (evt.type) {
      case "user.created": {
        const { id: clerkUserId, email_addresses, first_name, last_name } = evt.data;
        const primaryEmail = email_addresses?.[0]?.email_address;

        if (!primaryEmail) {
          console.warn(
            `Clerk ${env} user.created: No email found for Clerk user ${clerkUserId}`
          );
          break;
        }

        // Look up pre-created user by email (invite-only system)
        const { data: existingUser, error: lookupError } = await supabase
          .from("users")
          .select("id")
          .eq("email", primaryEmail)
          .maybeSingle();

        if (lookupError) {
          console.error(
            `Clerk ${env} user.created: Error looking up user by email ${primaryEmail}:`,
            lookupError
          );
          break;
        }

        if (existingUser) {
          // Link the pre-created user to their Clerk identity
          const displayName = [first_name, last_name]
            .filter(Boolean)
            .join(" ") || undefined;

          const updateFields: Record<string, string | undefined> = {
            [identityColumn]: clerkUserId,
          };
          if (displayName) {
            updateFields.display_name = displayName;
          }

          // Preserve legacy compatibility while auth paths migrate.
          if (env === "dev") {
            updateFields.external_id = clerkUserId;
          }

          const { error: updateError } = await supabase
            .from("users")
            .update(updateFields)
            .eq("id", existingUser.id);

          if (updateError) {
            console.error(
              `Clerk ${env} user.created: Error updating user ${existingUser.id}:`,
              updateError
            );
          } else {
            console.log(
              `Clerk ${env} user.created: Linked Clerk user ${clerkUserId} to existing user ${existingUser.id}`
            );
          }
        } else {
          // Auto-provision: create org + location + user for self-serve signup
          const displayName = [first_name, last_name]
            .filter(Boolean)
            .join(" ") || primaryEmail.split("@")[0];

          const result = await provisionNewAccount(supabase, {
            email: primaryEmail,
            displayName,
            clerkUserId,
            identityColumn,
          });

          if (result.error) {
            console.error(
              `Clerk ${env} user.created: Auto-provision failed for ${primaryEmail}:`,
              result.error
            );
          } else {
            // Set org_id in Clerk publicMetadata so the JWT template includes it
            const clerk = await clerkClient();
            await clerk.users.updateUserMetadata(clerkUserId, {
              publicMetadata: { org_id: result.orgId },
            });

            console.log(
              `Clerk ${env} user.created: Auto-provisioned org ${result.orgId} for ${primaryEmail}`
            );
          }
        }
        break;
      }

      case "user.updated": {
        const { id: clerkUserId, email_addresses, first_name, last_name } = evt.data;
        const primaryEmail = email_addresses?.[0]?.email_address;

        const displayName = [first_name, last_name]
          .filter(Boolean)
          .join(" ") || undefined;

        const updateFields: Record<string, string | undefined> = {};
        if (primaryEmail) updateFields.email = primaryEmail;
        if (displayName) updateFields.display_name = displayName;

        if (Object.keys(updateFields).length === 0) break;

        if (env === "dev") {
          updateFields.external_id = clerkUserId;
        }

        const { error: updateError } = await supabase
          .from("users")
          .update(updateFields)
          .eq(identityColumn, clerkUserId);

        if (updateError) {
          console.error(
            `Clerk ${env} user.updated: Error updating user with ${identityColumn} ${clerkUserId}:`,
            updateError
          );
        } else {
          console.log(
            `Clerk ${env} user.updated: Updated user with ${identityColumn} ${clerkUserId}`
          );
        }
        break;
      }

      case "user.deleted": {
        const { id: clerkUserId } = evt.data;
        const { error: updateError } = await supabase
          .from("users")
          .update({ is_active: false })
          .eq(identityColumn, clerkUserId);

        if (updateError) {
          console.error(
            `Clerk ${env} user.deleted: Error deactivating user with ${identityColumn} ${clerkUserId}:`,
            updateError
          );
        } else {
          console.log(
            `Clerk ${env} user.deleted: Deactivated user with ${identityColumn} ${clerkUserId}`
          );
        }
        break;
      }

      default:
        // Unhandled event type — acknowledge receipt
        console.log(`Clerk ${env} webhook: Unhandled event type ${evt.type}`);
    }
  } catch (err) {
    // Log but return 200 to prevent Clerk from retrying
    console.error("Clerk webhook: Unexpected error processing event:", err);
  }

  return NextResponse.json({ received: true }, { status: 200 });
}
