/**
 * Google Cloud Storage adapter for uploading PDF attachments.
 */

import { Storage } from "@google-cloud/storage";
import { config } from "../core/config.js";

let storage: Storage | null = null;

function getStorage(): Storage {
  if (!storage) {
    storage = new Storage({ projectId: config.gcpProjectId });
  }
  return storage;
}

/**
 * Upload a PDF buffer to GCS and return the `gs://` URI.
 *
 * @param teamId - Team that owns the document
 * @param filename - Original filename (e.g. "invoice-123.pdf")
 * @param data - Raw PDF bytes
 * @returns The full GCS URI (gs://bucket/prefix/teamId/filename)
 */
export async function uploadToGcs(
  teamId: string,
  filename: string,
  data: Buffer,
): Promise<string> {
  const bucket = getStorage().bucket(config.gcsBucket);
  const objectPath = `${config.gcsPrefix}${teamId}/${Date.now()}-${filename}`;
  const file = bucket.file(objectPath);

  await file.save(data, {
    contentType: "application/pdf",
    resumable: false,
    metadata: { cacheControl: "private, max-age=0" },
  });

  return `gs://${config.gcsBucket}/${objectPath}`;
}
