/** Shared helpers for MCP tool handlers. */

/** Wrap a JSON-serializable value in the MCP text-content response format. */
export function jsonResponse(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}

/** Remove non-serializable binary/in-memory fields from an invoice record. */
export function stripBinaryFields(record: Record<string, unknown>): Record<string, unknown> {
  const { pdf_bytes, page_texts, ...rest } = record;
  return rest;
}
