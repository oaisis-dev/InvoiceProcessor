/**
 * LLM output JSON parsing.
 *
 * Translated from backend/worker-invoice-processor/src/utils/json_parsing.py
 */

/**
 * Cleans and parses a Gemini LLM response formatted as a code block.
 * Handles responses wrapped in ```json ... ``` or '''json ... ''' fences.
 */
export function parseLlmOutput(
  llmResponse: string,
): Record<string, unknown> {
  let cleaned = llmResponse.trim();
  // Remove code fences
  cleaned = cleaned.replace(/^(```|''')[jJ][sS][oO][nN]\s*/m, "");
  cleaned = cleaned.replace(/(```|''')$/, "").trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    return {};
  }
}
