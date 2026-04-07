import crypto from "node:crypto";

/**
 * Generate a deterministic ID from an input string using SHA-256.
 * Used to deduplicate email attachments: hash of `${messageId}_${filename}`.
 */
export function generateDeterministicId(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}
