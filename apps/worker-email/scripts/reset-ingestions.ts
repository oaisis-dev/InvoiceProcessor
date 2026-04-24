/**
 * Reset script — wipe ingested email rows so the next worker-email
 * poll re-processes the same inbox fresh.
 *
 * Use when testing ingestion changes against historical emails that
 * have already been marked read / dedup'd. Without this, the worker's
 * message_id dedup + Gmail `is:unread` filter permanently skip
 * anything it has seen before.
 *
 * Clears (scoped by org_id, optional since-date):
 *   - invoice_line_items (FK on invoice_id)
 *   - invoices (that came from email attachments)
 *   - email_attachments
 *   - email_ingestions
 *   - Supabase Storage objects under `<org_id>/inbox/*`
 *
 * Does NOT touch:
 *   - email_accounts (OAuth tokens / last_polled timestamps)
 *   - email_allowed_senders / email_sender_recommendations
 *   - Gmail directly — you'll need to mark emails unread manually in the
 *     Gmail UI, or add --unread-since=<date> in a future iteration
 *     that uses the Gmail API's batchModify.
 *
 * Usage:
 *   bun run apps/worker-email/scripts/reset-ingestions.ts --org=<uuid>
 *   bun run apps/worker-email/scripts/reset-ingestions.ts --org=<uuid> --since=2026-04-23
 *   bun run apps/worker-email/scripts/reset-ingestions.ts --org=<uuid> --dry-run
 */

import { SupabaseClientManager } from "@invoiceprocessor/shared";

interface Options {
  orgId: string;
  since: Date | null;
  dryRun: boolean;
}

function parseArgs(): Options {
  const args = process.argv.slice(2);
  let orgId: string | null = null;
  let since: Date | null = null;
  let dryRun = false;

  for (const arg of args) {
    if (arg.startsWith("--org=")) orgId = arg.slice("--org=".length);
    else if (arg.startsWith("--since=")) {
      const raw = arg.slice("--since=".length);
      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid --since value: ${raw}. Use ISO-8601.`);
      }
      since = parsed;
    } else if (arg === "--dry-run") dryRun = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}. Pass --help for usage.`);
    }
  }

  if (!orgId) {
    throw new Error("--org=<uuid> is required. Pass --help for usage.");
  }
  return { orgId, since, dryRun };
}

const USAGE = `
reset-ingestions — wipe email ingestion rows so the next poll re-processes them.

Required:
  --org=<uuid>            Org (team) to reset.

Optional:
  --since=<iso-date>      Only wipe rows received on/after this date.
                           Example: --since=2026-04-23
  --dry-run               Print what would be deleted; make no changes.
  -h, --help              This help.
`;

async function main(): Promise<void> {
  const opts = parseArgs();

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SECRET_KEY;
  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      "SUPABASE_URL + SUPABASE_SECRET_KEY must be set (put them in apps/worker-email/.env and run via `bun run --cwd apps/worker-email ...`)",
    );
  }
  const db = new SupabaseClientManager(supabaseUrl, supabaseKey);

  console.log(
    `[reset] org=${opts.orgId}${opts.since ? ` since=${opts.since.toISOString()}` : ""}${opts.dryRun ? " (dry-run)" : ""}`,
  );

  // 1. Find candidate ingestions
  let ingestionQuery = db.client
    .from("email_ingestions")
    .select("id, subject, received_at")
    .eq("team_id", opts.orgId);
  if (opts.since) {
    ingestionQuery = ingestionQuery.gte("received_at", opts.since.toISOString());
  }
  const { data: ingestions, error: ingErr } = await ingestionQuery;
  if (ingErr) throw new Error(`ingestion lookup failed: ${ingErr.message}`);
  const ingestionIds = (ingestions ?? []).map((r) => r.id as string);
  console.log(`[reset] matched ${ingestionIds.length} email_ingestions`);

  if (ingestionIds.length === 0) {
    console.log("[reset] nothing to do.");
    return;
  }

  // 2. Find attachments → and their stored paths
  const { data: attachments, error: attErr } = await db.client
    .from("email_attachments")
    .select("id, stored_path, invoice_id")
    .in("email_ingestion_id", ingestionIds);
  if (attErr) throw new Error(`attachments lookup failed: ${attErr.message}`);
  const attachmentIds = (attachments ?? []).map((a) => a.id as string);
  const storedPaths = (attachments ?? [])
    .map((a) => a.stored_path as string | null)
    .filter((p): p is string => !!p);
  const invoiceIds = (attachments ?? [])
    .map((a) => a.invoice_id as string | null)
    .filter((i): i is string => !!i);
  console.log(
    `[reset] matched ${attachmentIds.length} email_attachments, ${invoiceIds.length} invoices, ${storedPaths.length} storage objects`,
  );

  if (opts.dryRun) {
    console.log("[reset] dry-run — stopping before any writes.");
    if (ingestions) console.log("[reset] sample:", ingestions.slice(0, 5));
    return;
  }

  // 3. Delete dependent rows. Order matters — FKs.
  //    invoice_line_items → invoices → email_attachments → email_ingestions → storage

  if (invoiceIds.length > 0) {
    const { error: liErr } = await db.client
      .from("invoice_line_items")
      .delete()
      .in("invoice_id", invoiceIds);
    if (liErr) throw new Error(`line items delete failed: ${liErr.message}`);
    console.log(`[reset] deleted invoice_line_items for ${invoiceIds.length} invoices`);

    const { error: invErr } = await db.client
      .from("invoices")
      .delete()
      .in("id", invoiceIds);
    if (invErr) throw new Error(`invoices delete failed: ${invErr.message}`);
    console.log(`[reset] deleted ${invoiceIds.length} invoices`);
  }

  const { error: attDelErr } = await db.client
    .from("email_attachments")
    .delete()
    .in("id", attachmentIds);
  if (attDelErr) throw new Error(`attachments delete failed: ${attDelErr.message}`);
  console.log(`[reset] deleted ${attachmentIds.length} email_attachments`);

  const { error: ingDelErr } = await db.client
    .from("email_ingestions")
    .delete()
    .in("id", ingestionIds);
  if (ingDelErr) throw new Error(`ingestions delete failed: ${ingDelErr.message}`);
  console.log(`[reset] deleted ${ingestionIds.length} email_ingestions`);

  // 4. Delete storage objects
  if (storedPaths.length > 0) {
    const { error: storageErr } = await db.client.storage
      .from("vault")
      .remove(storedPaths);
    if (storageErr) {
      // Non-fatal — DB is the source of truth; orphan storage objects
      // can be cleaned up separately.
      console.warn(
        `[reset] storage remove had errors (non-fatal): ${storageErr.message}`,
      );
    } else {
      console.log(`[reset] removed ${storedPaths.length} storage objects`);
    }
  }

  console.log("[reset] done.");
  console.log(
    "[reset] NEXT: mark the corresponding emails as UNREAD in Gmail (select → 'Mark as unread') so `is:unread` picks them up on the next poll.",
  );
}

main().catch((err) => {
  console.error("[reset] failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
