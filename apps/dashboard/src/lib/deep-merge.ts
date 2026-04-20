/**
 * Deep merge for plain JSONB payloads (what Postgres jsonb columns hold).
 *
 * Used by PUT /api/invoices/[id] to merge partial `normalized_document` or
 * `metadata` updates from the review page without clobbering siblings of the
 * keys being updated. Worker-owned subtrees (metadata.ocr, metadata.parsing,
 * normalized_document.line_items extras, etc.) must survive a review-edit
 * that only touches one leaf.
 *
 * Semantics:
 *  - Plain objects are recursively merged (incoming keys win on leaves).
 *  - Arrays are replaced wholesale (Array semantics differ per field; the
 *    review page sends the full updated list when it wants to change an
 *    array).
 *  - null / primitives / Date / class instances: replaced wholesale.
 *  - `undefined` on the incoming side is skipped (deletion requires an
 *    explicit null from the caller).
 */
export function deepMerge<T extends Record<string, unknown>>(
  existing: T,
  incoming: Record<string, unknown>,
): T {
  const result: Record<string, unknown> = { ...existing };
  for (const [key, value] of Object.entries(incoming)) {
    if (value === undefined) continue;
    if (isPlainObject(value) && isPlainObject(result[key])) {
      result[key] = deepMerge(
        result[key] as Record<string, unknown>,
        value as Record<string, unknown>,
      );
    } else {
      result[key] = value;
    }
  }
  return result as T;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}
