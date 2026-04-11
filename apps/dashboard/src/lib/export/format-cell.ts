/**
 * Format a raw value for a cell in the selected-invoices XLSX export.
 *
 * Returns both the value (as the type ExcelJS should write) and an optional
 * numFmt so the caller can apply it without re-inspecting the type code.
 */

export interface FormattedCell {
  value: string | number | Date | null;
  numFmt?: string;
}

const CURRENCY_FORMAT = "$#,##0.00";
const NUMBER_FORMAT = "#,##0.##";
const DATE_FORMAT = "yyyy-mm-dd";

/**
 * Parse a "YYYY-MM-DD" (or ISO) string into a JS Date using local time.
 * Returns null for empty / unparseable input so the cell stays blank.
 */
function parseDateString(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Prefer strict "YYYY-MM-DD" parsing to avoid timezone off-by-one.
  const ymd = trimmed.slice(0, 10).split("-");
  if (ymd.length === 3) {
    const year = parseInt(ymd[0]!, 10);
    const month = parseInt(ymd[1]!, 10) - 1;
    const day = parseInt(ymd[2]!, 10);
    if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
      const d = new Date(year, month, day);
      if (!isNaN(d.getTime())) return d;
    }
  }

  const fallback = new Date(trimmed);
  return isNaN(fallback.getTime()) ? null : fallback;
}

/**
 * Prefix cells that start with a formula trigger character with a single
 * apostrophe to prevent CSV/XLSX formula injection.
 *
 * Any string value whose first non-whitespace character is `=`, `+`, `-`,
 * or `@` gets `'` prepended. Excel treats a leading apostrophe as "this is
 * a literal string, not a formula" and does NOT render the apostrophe in
 * the cell — but ExcelJS writes the apostrophe into the xlsx and it WILL
 * appear in the preview table (this is by design: the preview needs to
 * exactly match what the generator emits so we never diverge).
 *
 * Numeric / Date / boolean cells are immune because they're written as
 * typed values, not strings — only the string-output code paths in
 * formatCell() pass through here.
 *
 * Applied to both preview display strings and xlsx raw values.
 */
function sanitizeFormulaInjection(value: string): string {
  if (value.length === 0) return value;
  // Skip any leading whitespace when detecting the trigger char.
  let i = 0;
  while (i < value.length && (value[i] === " " || value[i] === "\t")) i++;
  const first = value[i];
  if (first === "=" || first === "+" || first === "-" || first === "@") {
    return `'${value}`;
  }
  return value;
}

function toNumber(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number") return isNaN(value) ? null : value;
  if (typeof value === "string") {
    const cleaned = value.replace(/[$,\s]/g, "");
    if (!cleaned) return null;
    const n = Number(cleaned);
    return isNaN(n) ? null : n;
  }
  return null;
}

export function formatCell(
  value: unknown,
  valueTypeCode: string,
  _typeMetadata: Record<string, unknown> = {},
): FormattedCell {
  if (value === null || value === undefined || value === "") {
    return { value: null };
  }

  switch (valueTypeCode) {
    case "currency_amount": {
      // Numeric cells are immune to formula injection — they ship as typed
      // numbers, not strings. No guard needed.
      const n = toNumber(value);
      return { value: n, numFmt: CURRENCY_FORMAT };
    }
    case "number": {
      const n = toNumber(value);
      return { value: n, numFmt: NUMBER_FORMAT };
    }
    case "date": {
      if (value instanceof Date) {
        return { value, numFmt: DATE_FORMAT };
      }
      const parsed =
        typeof value === "string" ? parseDateString(value) : null;
      if (parsed) {
        return { value: parsed, numFmt: DATE_FORMAT };
      }
      // Unparseable date string falls back to a sanitized string cell.
      const raw = typeof value === "string" ? value : String(value);
      return { value: sanitizeFormulaInjection(raw) };
    }
    case "boolean": {
      if (typeof value === "boolean") return { value: value ? "Yes" : "No" };
      return { value: sanitizeFormulaInjection(String(value)) };
    }
    case "json": {
      try {
        return { value: sanitizeFormulaInjection(JSON.stringify(value)) };
      } catch {
        return { value: sanitizeFormulaInjection(String(value)) };
      }
    }
    case "string":
    case "enum":
    default: {
      const raw = typeof value === "string" ? value : String(value);
      return { value: sanitizeFormulaInjection(raw) };
    }
  }
}
