import "server-only";

import { Storage, type Bucket } from "@google-cloud/storage";
import { createClient } from "@supabase/supabase-js";

/**
 * Local-development bypass: when SUPABASE_URL points at a local instance,
 * route uploads/downloads to Supabase Storage instead of GCS. This matches
 * the OCR service's storage adapter (`ocr-service/src/adapters/storage.py`),
 * which always reads from Supabase Storage, so local end-to-end works
 * without running a GCS emulator.
 *
 * Production + staging paths are unchanged: env points at real GCS and the
 * original Storage client is used.
 */
function isLocalSupabase(): boolean {
  const url = process.env.SUPABASE_URL ?? "";
  return (
    url.startsWith("http://127.0.0.1") ||
    url.startsWith("http://localhost") ||
    url.startsWith("http://host.docker.internal")
  );
}

const LOCAL_BUCKET = "invoices";

let _bucket: Bucket | null = null;

function getBucket(): Bucket {
  if (!_bucket) {
    const projectId = process.env.GCP_PROJECT_ID;
    const bucketName = process.env.GCS_BUCKET_NAME;
    if (!projectId) throw new Error("GCP_PROJECT_ID env var is required");
    if (!bucketName) throw new Error("GCS_BUCKET_NAME env var is required");
    _bucket = new Storage({ projectId }).bucket(bucketName);
  }
  return _bucket;
}

function getLocalSupabase() {
  const url = process.env.SUPABASE_URL!;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) {
    throw new Error(
      "SUPABASE_SECRET_KEY is required when dashboard runs against local Supabase for storage",
    );
  }
  return createClient(url, key).storage.from(LOCAL_BUCKET);
}

/**
 * Upload a file to GCS (or local Supabase Storage when SUPABASE_URL is local).
 */
export async function uploadToGcs(
  storedPath: string,
  data: Buffer,
  contentType: string
): Promise<void> {
  if (isLocalSupabase()) {
    const { error } = await getLocalSupabase().upload(storedPath, data, {
      contentType,
      upsert: true,
    });
    if (error) throw new Error(`Local Supabase upload failed: ${error.message}`);
    return;
  }
  const file = getBucket().file(storedPath);
  await file.save(data, { contentType, resumable: false });
}

/**
 * Download a file as a Buffer.
 */
export async function downloadFromGcs(storedPath: string): Promise<Buffer> {
  if (isLocalSupabase()) {
    const { data, error } = await getLocalSupabase().download(storedPath);
    if (error || !data)
      throw new Error(`Local Supabase download failed: ${error?.message ?? "no data"}`);
    return Buffer.from(await data.arrayBuffer());
  }
  const file = getBucket().file(storedPath);
  const [contents] = await file.download();
  return contents;
}

/**
 * Delete a file. Silently succeeds if the file does not exist.
 */
export async function deleteFromGcs(storedPath: string): Promise<void> {
  if (isLocalSupabase()) {
    // Supabase Storage returns success even when the object is missing.
    await getLocalSupabase().remove([storedPath]);
    return;
  }
  const file = getBucket().file(storedPath);
  await file.delete({ ignoreNotFound: true });
}
