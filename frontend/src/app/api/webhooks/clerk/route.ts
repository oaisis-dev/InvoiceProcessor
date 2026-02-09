import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { createAdminClient } from "@/lib/supabase/admin";
import { type NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  let evt;

  try {
    evt = await verifyWebhook(request);
  } catch (err) {
    console.error("Webhook verification failed:", err);
    return NextResponse.json(
      { error: "Webhook verification failed" },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();

  try {
    switch (evt.type) {
      case "user.created": {
        const { id: clerkUserId, email_addresses, first_name, last_name } = evt.data;
        const primaryEmail = email_addresses?.[0]?.email_address;

        if (!primaryEmail) {
          console.warn(
            `Clerk user.created: No email found for Clerk user ${clerkUserId}`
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
            `Clerk user.created: Error looking up user by email ${primaryEmail}:`,
            lookupError
          );
          break;
        }

        if (existingUser) {
          // Link the pre-created user to their Clerk identity
          const displayName = [first_name, last_name]
            .filter(Boolean)
            .join(" ") || undefined;

          const { error: updateError } = await supabase
            .from("users")
            .update({
              external_id: clerkUserId,
              ...(displayName ? { display_name: displayName } : {}),
            })
            .eq("id", existingUser.id);

          if (updateError) {
            console.error(
              `Clerk user.created: Error updating user ${existingUser.id}:`,
              updateError
            );
          } else {
            console.log(
              `Clerk user.created: Linked Clerk user ${clerkUserId} to existing user ${existingUser.id}`
            );
          }
        } else {
          console.warn(
            `Clerk user.created: No pre-existing user found for email ${primaryEmail}. ` +
            `This is an invite-only system — users must be pre-created in the database.`
          );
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

        const { error: updateError } = await supabase
          .from("users")
          .update(updateFields)
          .eq("external_id", clerkUserId);

        if (updateError) {
          console.error(
            `Clerk user.updated: Error updating user with external_id ${clerkUserId}:`,
            updateError
          );
        } else {
          console.log(
            `Clerk user.updated: Updated user with external_id ${clerkUserId}`
          );
        }
        break;
      }

      default:
        // Unhandled event type — acknowledge receipt
        console.log(`Clerk webhook: Unhandled event type ${evt.type}`);
    }
  } catch (err) {
    // Log but return 200 to prevent Clerk from retrying
    console.error("Clerk webhook: Unexpected error processing event:", err);
  }

  return NextResponse.json({ received: true }, { status: 200 });
}
