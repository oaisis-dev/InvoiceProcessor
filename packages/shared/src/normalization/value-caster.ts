/**
 * ValueCaster -- cast raw strings to typed values using resolved settings.
 * Dispatches on base_kind: text, numeric, date, boolean, json.
 *
 * Date handling: supports EU (DD/MM/YYYY), US (MM/DD/YYYY), ISO (YYYY-MM-DD)
 * and other formats. Unambiguous dates are auto-detected; ambiguous ones
 * use the date_input_format setting to resolve.
 */

import type { CastResult, EffectiveSettings } from "./types.js";

// ---------------------------------------------------------------------------
// Date parsing
// ---------------------------------------------------------------------------

/** Written-out month names for natural-language date parsing. */
const MONTH_NAMES: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * Try to parse a natural-language date like "March 14, 2026" or "14 Mar 2026".
 */
function tryParseNaturalDate(rawStr: string): string | null {
  const s = rawStr.replace(/,/g, " ").replace(/\s+/g, " ").trim();
  const parts = s.split(" ");
  if (parts.length < 2) return null;

  let month = 0;
  let day = 0;
  let year = 0;

  for (const part of parts) {
    const lower = part.toLowerCase().replace(/[^a-z]/g, "");
    const m = MONTH_NAMES[lower];
    if (m) {
      month = m;
      continue;
    }
    const num = parseInt(part.replace(/[^0-9]/g, ""), 10);
    if (isNaN(num)) continue;
    if (num > 31) {
      year = num;
    } else if (day === 0) {
      day = num;
    } else if (year === 0) {
      year = num;
    }
  }

  if (!month || !day || !year) return null;
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Parse a numeric date string given an explicit format.
 * Returns ISO YYYY-MM-DD or null.
 */
function tryParseDate(rawStr: string, fmt: string): string | null {
  const separators = fmt.replace(/[A-Z]/g, "");
  const sep = separators[0] ?? "-";
  const parts = rawStr.split(sep);
  const fmtParts = fmt.split(sep);

  if (parts.length !== fmtParts.length || parts.length < 3) return null;

  let year = 0;
  let month = 0;
  let day = 0;

  for (let i = 0; i < fmtParts.length; i++) {
    const token = fmtParts[i]!;
    const val = parseInt(parts[i]!, 10);
    if (isNaN(val)) return null;

    if (token === "YYYY") year = val;
    else if (token === "YY") year = val + 2000;
    else if (token === "MM") month = val;
    else if (token === "DD") day = val;
  }

  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;

  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Smart auto-parse that handles ambiguous dates by detecting whether the
 * format is EU (DD/MM) or US (MM/DD).
 *
 * Logic:
 *   - YYYY-MM-DD / YYYY/MM/DD → ISO, unambiguous
 *   - DD.MM.YYYY → EU convention (dots are always day-first)
 *   - XX/YY/ZZZZ or XX-YY-ZZZZ:
 *       - If XX > 12: must be DD (EU format)
 *       - If YY > 12: must be DD (US format)
 *       - If both ≤ 12: ambiguous → use preferEU hint
 *   - Natural language: "March 14, 2026", "14 Mar 2026"
 */
function smartParseDate(
  rawStr: string,
  preferEU: boolean,
): string | null {
  const s = rawStr.trim();

  // 1. Try natural language first ("March 14, 2026", "14-Mar-2026")
  if (/[a-zA-Z]/.test(s)) {
    return tryParseNaturalDate(s);
  }

  // 2. ISO: YYYY-MM-DD or YYYY/MM/DD
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(s)) {
    const sep = s.includes("/") ? "/" : "-";
    const parts = s.split(sep);
    const year = parseInt(parts[0]!, 10);
    const month = parseInt(parts[1]!, 10);
    const day = parseInt(parts[2]!, 10);
    if (year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  // 3. Dot-separated: always EU (DD.MM.YYYY)
  if (/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(s)) {
    return tryParseDate(s, "DD.MM.YYYY");
  }

  // 4. Slash or dash separated: XX/YY/ZZZZ or XX-YY-ZZZZ
  const m = s.match(/^(\d{1,2})([-/])(\d{1,2})\2(\d{2,4})$/);
  if (m) {
    const a = parseInt(m[1]!, 10);
    const b = parseInt(m[3]!, 10);
    let year = parseInt(m[4]!, 10);
    if (year < 100) year += 2000;
    const sep = m[2]!;
    const fmt = sep === "/" ? "/" : "-";

    // Unambiguous: first part > 12 → must be day (EU)
    if (a > 12 && b <= 12) {
      return tryParseDate(s, `DD${fmt}MM${fmt}YYYY`);
    }

    // Unambiguous: second part > 12 → must be day (US)
    if (b > 12 && a <= 12) {
      return tryParseDate(s, `MM${fmt}DD${fmt}YYYY`);
    }

    // Both > 12 → invalid
    if (a > 12 && b > 12) return null;

    // Ambiguous: both ≤ 12 → use preference
    if (preferEU) {
      return tryParseDate(s, `DD${fmt}MM${fmt}YYYY`);
    }
    return tryParseDate(s, `MM${fmt}DD${fmt}YYYY`);
  }

  return null;
}

// ---------------------------------------------------------------------------
// Date format suggestion
// ---------------------------------------------------------------------------

const DATE_PATTERN_HINTS: [RegExp, string][] = [
  [/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD"],
  [/^\d{2}\/\d{2}\/\d{4}$/, "MM/DD/YYYY"],
  [/^\d{2}\.\d{2}\.\d{4}$/, "DD.MM.YYYY"],
  [/^\d{2}-\d{2}-\d{4}$/, "MM-DD-YYYY"],
  [/^\d{4}\/\d{2}\/\d{4}$/, "YYYY/MM/DD"],
];

function suggestDateFormat(rawValue: string): string | null {
  for (const [pattern, fmt] of DATE_PATTERN_HINTS) {
    if (pattern.test(rawValue.trim())) {
      return fmt;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// ValueCaster
// ---------------------------------------------------------------------------

const DEFAULT_SETTINGS: EffectiveSettings = {
  currency_code: "USD",
  date_input_format: "auto",
  date_display_format: "YYYY-MM-DD",
  decimal_separator: "auto",
  thousands_separator: "auto",
};

export class ValueCaster {
  cast(
    rawValue: string,
    baseKind: string,
    parseHint?: Record<string, unknown> | null,
    settings?: EffectiveSettings | null,
  ): CastResult {
    const effectiveSettings = settings ?? DEFAULT_SETTINGS;
    const hint = parseHint ?? {};
    const rawStr = rawValue != null ? String(rawValue).trim() : "";

    if (!rawStr) {
      return { success: true, raw_value: rawStr, parsed_value: null };
    }

    try {
      if (baseKind === "text") return this.castText(rawStr);
      if (baseKind === "numeric")
        return this.castNumeric(rawStr, hint, effectiveSettings);
      if (baseKind === "date")
        return this.castDate(rawStr, effectiveSettings);
      if (baseKind === "boolean") return this.castBoolean(rawStr);
      if (baseKind === "json") return this.castJson(rawStr);
      return { success: true, raw_value: rawStr, parsed_value: rawStr };
    } catch (e) {
      return {
        success: false,
        raw_value: rawStr,
        error: String(e),
      };
    }
  }

  private castText(rawStr: string): CastResult {
    return { success: true, raw_value: rawStr, parsed_value: rawStr };
  }

  private castNumeric(
    rawStr: string,
    parseHint: Record<string, unknown>,
    settings: EffectiveSettings,
  ): CastResult {
    let s = rawStr;

    if (parseHint.strip_symbols) {
      s = s.replace(/[^\d.,\-\s]/g, "").trim();
    }

    if (!s) {
      return { success: true, raw_value: rawStr, parsed_value: null };
    }

    const decimalSep = settings.decimal_separator;
    const thousandsSep = settings.thousands_separator;

    try {
      let value: number;
      if (decimalSep === "auto" || thousandsSep === "auto") {
        value = this.autoParseNumber(s);
      } else {
        if (thousandsSep) {
          s = s.split(thousandsSep).join("");
        }
        if (decimalSep && decimalSep !== ".") {
          s = s.split(decimalSep).join(".");
        }
        value = parseFloat(s);
        if (isNaN(value)) throw new Error("NaN");
      }
      return {
        success: true,
        raw_value: rawStr,
        parsed_value: Math.round(value * 10000) / 10000,
      };
    } catch {
      return {
        success: false,
        raw_value: rawStr,
        error: "numeric_parse_failed",
      };
    }
  }

  private autoParseNumber(s: string): number {
    s = s.replace(/\u00a0/g, "").replace(/ /g, "").trim();

    const hasDot = s.includes(".");
    const hasComma = s.includes(",");

    if (hasDot && hasComma) {
      const lastDot = s.lastIndexOf(".");
      const lastComma = s.lastIndexOf(",");
      if (lastDot > lastComma) {
        return parseFloat(s.replace(/,/g, ""));
      }
      return parseFloat(s.replace(/\./g, "").replace(/,/g, "."));
    }

    if (hasComma && !hasDot) {
      const parts = s.split(",");
      if (parts.length > 1 && parts.slice(1).every((p) => p.length === 3)) {
        return parseFloat(s.replace(/,/g, ""));
      }
      return parseFloat(s.replace(/,/g, "."));
    }

    const val = parseFloat(s);
    if (isNaN(val)) throw new Error("NaN");
    return val;
  }

  private castDate(
    rawStr: string,
    settings: EffectiveSettings,
  ): CastResult {
    const fmt = settings.date_input_format;

    // Explicit format specified → try it directly
    if (fmt !== "auto") {
      // Check if the format is a region hint
      const isEU = fmt === "DD/MM/YYYY" || fmt === "DD.MM.YYYY" || fmt === "DD-MM-YYYY" || fmt === "EU";

      if (fmt === "EU" || fmt === "US") {
        const parsed = smartParseDate(rawStr, fmt === "EU");
        if (parsed) {
          return { success: true, raw_value: rawStr, parsed_value: parsed };
        }
      } else {
        const parsed = tryParseDate(rawStr, fmt);
        if (parsed) {
          return { success: true, raw_value: rawStr, parsed_value: parsed };
        }
        // If explicit format failed, try smart parse with the format's region hint
        const smartParsed = smartParseDate(rawStr, isEU);
        if (smartParsed) {
          return { success: true, raw_value: rawStr, parsed_value: smartParsed };
        }
      }

      const suggested = suggestDateFormat(rawStr);
      return {
        success: false,
        raw_value: rawStr,
        error: "date_format_mismatch",
        attempted_format: fmt,
        suggested_format: suggested,
      };
    }

    // Auto mode: smart parse (defaults to US for ambiguous dates)
    const parsed = smartParseDate(rawStr, false);
    if (parsed) {
      return { success: true, raw_value: rawStr, parsed_value: parsed };
    }

    const suggested = suggestDateFormat(rawStr);
    return {
      success: false,
      raw_value: rawStr,
      error: "date_format_unrecognized",
      suggested_format: suggested,
    };
  }

  private castBoolean(rawStr: string): CastResult {
    const lower = rawStr.toLowerCase();
    if (["true", "yes", "1", "y", "on"].includes(lower)) {
      return { success: true, raw_value: rawStr, parsed_value: true };
    }
    if (["false", "no", "0", "n", "off"].includes(lower)) {
      return { success: true, raw_value: rawStr, parsed_value: false };
    }
    return {
      success: false,
      raw_value: rawStr,
      error: "boolean_parse_failed",
    };
  }

  private castJson(rawStr: string): CastResult {
    try {
      const parsed = JSON.parse(rawStr);
      return { success: true, raw_value: rawStr, parsed_value: parsed };
    } catch {
      return {
        success: false,
        raw_value: rawStr,
        error: "json_parse_failed",
      };
    }
  }
}
