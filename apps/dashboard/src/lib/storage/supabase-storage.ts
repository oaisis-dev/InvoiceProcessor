import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

const DEFAULT_BUCKET = "invoices";

function getBucketName(): string {
  return process.env.SUPABASE_INVOICE_BUCKET ?? DEFAULT_BUCKET;
}

function getStorage() {
  return createAdminClient().storage.from(getBucketName());
}

export async function uploadFile(
  storedPath: string,
  data: Buffer | Uint8Array,
  contentType: string
): Promise<void> {
  const { error } = await getStorage().upload(storedPath, data, {
    contentType,
    upsert: true,
  });
  if (error) {
    throw new Error(`Supabase Storage upload failed (${storedPath}): ${error.message}`);
  }
}

export async function downloadFile(storedPath: string): Promise<Buffer> {
  const { data, error } = await getStorage().download(storedPath);
  if (error || !data) {
    throw new Error(
      `Supabase Storage download failed (${storedPath}): ${error?.message ?? "no data"}`
    );
  }
  return Buffer.from(await data.arrayBuffer());
}

export async function deleteFile(storedPath: string): Promise<void> {
  const { error } = await getStorage().remove([storedPath]);
  if (error) {
    throw new Error(`Supabase Storage delete failed (${storedPath}): ${error.message}`);
  }
}
