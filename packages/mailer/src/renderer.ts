/**
 * Pug template renderer with in-memory compile cache.
 *
 * Templates live in `src/templates/` and are compiled on first use.
 * Pug auto-escapes interpolated values, so callers do not need to
 * pre-escape data passed as locals.
 */

import pug from "pug";
import path from "node:path";

type CompiledTemplate = (locals?: Record<string, unknown>) => string;

const templateCache = new Map<string, CompiledTemplate>();
const TEMPLATE_DIR = path.join(import.meta.dirname, "templates");

/**
 * Render a Pug template to an HTML string.
 *
 * @param templateName - Template file name without extension (e.g. "notification", "contact-form")
 * @param locals - Data passed to the template
 * @returns Rendered HTML string
 */
export function render(
  templateName: string,
  locals: Record<string, unknown> = {},
): string {
  let compileFn = templateCache.get(templateName);
  if (!compileFn) {
    const filePath = path.join(TEMPLATE_DIR, `${templateName}.pug`);
    compileFn = pug.compileFile(filePath);
    templateCache.set(templateName, compileFn);
  }
  return compileFn(locals);
}
