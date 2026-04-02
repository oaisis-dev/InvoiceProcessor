/**
 * ValueCaster -- cast raw strings to typed values using resolved settings.
 * Dispatches on base_kind: text, numeric, date, boolean, json.
 */

import type { CastResult, EffectiveSettings } from "./types.js";

const DATE_TOKENS: Record<string, string> = {
  YYYY: "%Y",
  YY: "%y",
  MM: "%m",
  DD: "%d",
};

const AUTO_DATE_FORMATS: string[] = [
  "MM/DD/YYYY",
  "YYYY-MM-DD",
  "DD/MM/YYYY",
  "DD.MM.YYYY",
  "MM-DD-YYYY",
  "YYYY/MM/DD",
  "DD-MM-YYYY",
];

const DATE_PATTERN_HINTS: [RegExp, string][] = [
  [/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD"],
  [/^\d{2}\/\d{2}\/\d{4}$/, "MM/DD/YYYY"],
  [/^\d{2}\.\d{2}\.\d{4}$/, "DD.MM.YYYY"],
  [/^\d{2}-\d{2}-\d{4}$/, "MM-DD-YYYY"],
  [/^\d{4}\/\d{2}\/\d{4}$/, "YYYY/MM/DD"],
];

function formatToRegex(
  fmt: string,
): { regex: RegExp; groups: string[] } | null {
  // Convert format tokens to capture groups
  let pattern = fmt;
  const groups: string[] = [];
  const tokenOrder = [
    ["YYYY", "(\\d{4})"],
    ["YY", "(\\d{2})"],
    ["MM", "(\\d{2})"],
    ["DD", "(\\d{2})"],
  ] as const;

  for (const [token, regex] of tokenOrder) {
    if (pattern.includes(token)) {
      const escaped = pattern.replace(
        /[.*+?^${}()|[\]\\]/g,
        (m) => (m === token[0] ? m : `\\${m}`),
      );
      // Simple replacement approach
      groups.push(token);
      pattern = pattern.replace(token, regex);
    }
  }

  // Escape remaining special chars (like / and .)
  let finalPattern = "";
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i]!;
    if (ch === "(" || ch === "\\" || ch === ")" || ch === "d" || ch === "{" || ch === "}" || ch === "+") {
      finalPattern += ch;
    } else if (ch === "/" || ch === ".") {
      finalPattern += "\\" + ch;
    } else {
      finalPattern += ch;
    }
    i++;
  }

  try {
    return { regex: new RegExp("^" + finalPattern + "$"), groups };
  } catch {
    return null;
  }
}

function tryParseDate(
  rawStr: string,
  fmt: string,
): string | null {
  // Simpler approach: map format to extraction pattern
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

function suggestDateFormat(rawValue: string): string | null {
  for (const [pattern, fmt] of DATE_PATTERN_HINTS) {
    if (pattern.test(rawValue.trim())) {
      return fmt;
    }
  }
  return null;
}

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

    if (fmt === "auto") {
      return this.autoParseDate(rawStr);
    }

    const parsed = tryParseDate(rawStr, fmt);
    if (parsed) {
      return { success: true, raw_value: rawStr, parsed_value: parsed };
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

  private autoParseDate(rawStr: string): CastResult {
    for (const fmt of AUTO_DATE_FORMATS) {
      const parsed = tryParseDate(rawStr, fmt);
      if (parsed) {
        return { success: true, raw_value: rawStr, parsed_value: parsed };
      }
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
