import { createClient } from "@supabase/supabase-js";

const INVOICE_ID = process.argv[2];
if (!INVOICE_ID) {
  console.error("Usage: bun run scripts/delete-invoice.ts <invoice_id>");
  process.exit(1);
}

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("Missing SUPABASE_URL / SUPABASE_SECRET_KEY in env");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

const { data: existing, error: fetchErr } = await supabase
  .from("invoices")
  .select("id, stored_path, vendor_name, invoice_number, status")
  .eq("id", INVOICE_ID)
  .maybeSingle();

if (fetchErr) {
  console.error("fetch failed:", fetchErr.message);
  process.exit(1);
}
if (!existing) {
  console.log(`invoice ${INVOICE_ID} not found — nothing to do`);
  process.exit(0);
}

console.log("found:", existing);

if (existing.stored_path) {
  const path = existing.stored_path as string;
  const bucket = path.startsWith("invoices/") ? "invoices" : "vault";
  const object = bucket === "invoices" ? path.replace(/^invoices\//, "") : path;
  const { error: storageErr } = await supabase.storage.from(bucket).remove([object]);
  if (storageErr) {
    console.warn(`storage delete warn (${bucket}/${object}):`, storageErr.message);
  } else {
    console.log(`storage deleted: ${bucket}/${object}`);
  }
}

const { error: delErr } = await supabase.from("invoices").delete().eq("id", INVOICE_ID);
if (delErr) {
  console.error("db delete failed:", delErr.message);
  process.exit(1);
}

console.log(`db row deleted: ${INVOICE_ID}`);
