/**
 * Format a raw value for a cell in the selected-invoices XLSX export.
 *
 * Returns both the value (as the type ExcelJS should write) and an optional
 * numFmt so the caller can apply it without re-inspecting the type code.
 *
 * Phase 10 — accepts optional `OrgFormatSettings` so dates and numbers render
 * in the org's chosen shape when the caller has them. Callers without the
 * settings keep the legacy US-hardcoded numFmt strings (back-compat).
 */

import type { OrgFormatSettings } from "@/lib/settings/format-settings";

export interface FormattedCell {
  value: string | number | Date | null;
  numFmt?: string;
}

const LEGACY_CURRENCY_FORMAT = "$#,##0.00";
const LEGACY_NUMBER_FORMAT = "#,##0.##";
const LEGACY_DATE_FORMAT = "yyyy-mm-dd";

/**
 * Build ExcelJS numFmt strings from the org's separator preferences. Excel
 * uses `[$loc]` headers to control separators — the workaround is to emit
 * format strings that use the literal separator characters directly.
 *
 * The legacy format "$#,##0.00" carries US separators hardcoded. When we
 * have settings, we substitute the chosen separators in.
 */
function buildNumFmts(
  settings: OrgFormatSettings | undefined,
): { currency: string; number: string; date: string } {
  if (!settings) {
    return {
      currency: LEGACY_CURRENCY_FORMAT,
      number: LEGACY_NUMBER_FORMAT,
      date: LEGACY_DATE_FORMAT,
    };
  }
  // ExcelJS accepts format codes using single-quoted literal characters for
  // separators. "\t" works for a literal comma/period/space in the digit
  // grouping slot. ExcelJS honours locale settings at open-time too, but
  // hardcoding the literal separator makes the export look the same when
  // opened in Excel regardless of the reader's machine locale.
  const t = settings.thousands_separator;
  const d = settings.decimal_separator;
  const q = (c: string) => (c === "" ? "" : `"${c}"`);
  // number: #<thousands>##0<decimal>## (up to 2 frac digits)
  const number = t ? `#${q(t)}##0${q(d)}##` : `#0${q(d)}##`;
  const currency = t ? `"$"#${q(t)}##0${q(d)}00` : `"$"#0${q(d)}00`;
  return {
    currency,
    number,
    date: dateFormatToExcel(settings.date_display_format),
  };
}

function dateFormatToExcel(pattern: string): string {
  // ExcelJS formats use mm / dd / yyyy literally (case-insensitive in practice
  // but lowercase is the convention).
  return pattern
    .replace(/YYYY/g, "yyyy")
    .replace(/MM/g, "mm")
    .replace(/DD/g, "dd");
}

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
  settings?: OrgFormatSettings,
): FormattedCell {
  if (value === null || value === undefined || value === "") {
    return { value: null };
  }

  const numFmts = buildNumFmts(settings);

  switch (valueTypeCode) {
    case "currency_amount": {
      // Numeric cells are immune to formula injection — they ship as typed
      // numbers, not strings. No guard needed.
      const n = toNumber(value);
      return { value: n, numFmt: numFmts.currency };
    }
    case "number": {
      const n = toNumber(value);
      return { value: n, numFmt: numFmts.number };
    }
    case "date": {
      if (value instanceof Date) {
        return { value, numFmt: numFmts.date };
      }
      const parsed =
        typeof value === "string" ? parseDateString(value) : null;
      if (parsed) {
        return { value: parsed, numFmt: numFmts.date };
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
