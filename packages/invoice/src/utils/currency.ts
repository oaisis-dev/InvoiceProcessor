/**
 * Currency-aware amount parsing with decimal separator auto-detection.
 *
 * Translated from backend/worker-invoice-processor/src/utils/currency.py
 */

/** Unicode currency symbols we recognise. */
const CURRENCY_SYMBOLS = new Set("$\u20AC\u00A3\u00A5\u20B9\u20A9\u20BA\u20BD\u20AB\u20B1\u20B4\u20A8");

const SYMBOL_TO_ISO: Record<string, string> = {
  "$": "USD",
  "\u20AC": "EUR",
  "\u00A3": "GBP",
  "\u00A5": "JPY",
  "\u20B9": "INR",
  "\u20A9": "KRW",
  "\u20BA": "TRY",
  "\u20BD": "RUB",
  "\u20AB": "VND",
  "\u20B1": "PHP",
  "\u20B4": "UAH",
  "\u20A8": "PKR",
};

const ISO_CODE_RE = /^([A-Z]{3})\s+|\s+([A-Z]{3})$/;

function stripCurrency(s: string): [string, string | null] {
  s = s.trim();
  let currency: string | null = null;

  if (s.length > 0 && CURRENCY_SYMBOLS.has(s[0]!)) {
    currency = SYMBOL_TO_ISO[s[0]!] ?? null;
    s = s.slice(1).trimStart();
  } else if (s.length > 0 && CURRENCY_SYMBOLS.has(s[s.length - 1]!)) {
    currency = SYMBOL_TO_ISO[s[s.length - 1]!] ?? null;
    s = s.slice(0, -1).trimEnd();
  } else {
    const m = ISO_CODE_RE.exec(s);
    if (m) {
      currency = m[1] ?? m[2] ?? null;
      s = s.replace(ISO_CODE_RE, "").trim();
    }
  }

  return [s, currency];
}

function normalizeNumber(s: string): number {
  // Strip whitespace used as thousands separator
  s = s.replace(/\u00a0/g, "").replace(/ /g, "").trim();

  const hasDot = s.includes(".");
  const hasComma = s.includes(",");

  if (hasDot && hasComma) {
    const lastDot = s.lastIndexOf(".");
    const lastComma = s.lastIndexOf(",");
    if (lastDot > lastComma) {
      // US: 1,234.56
      return Number.parseFloat(s.replace(/,/g, ""));
    }
    // EU: 1.234,56
    return Number.parseFloat(s.replace(/\./g, "").replace(",", "."));
  }

  if (hasComma && !hasDot) {
    const parts = s.split(",");
    // All groups after the first comma have exactly 3 digits -> thousands
    if (parts.slice(1).every((p) => p.length === 3)) {
      return Number.parseFloat(s.replace(/,/g, ""));
    }
    // Otherwise comma is decimal: "1234,56"
    return Number.parseFloat(s.replace(",", "."));
  }

  // Dot-only or no separators
  return Number.parseFloat(s);
}

export interface CurrencyParseResult {
  amount: number;
  currency: string | null;
}

/**
 * Parse a currency string, returning both the numeric amount and the
 * detected currency code. Returns null when value is null or unparseable.
 */
export function parseCurrency(
  value: unknown,
): CurrencyParseResult | null {
  if (value == null) return null;
  if (typeof value === "number")
    return { amount: value, currency: null };
  const s = String(value).trim();
  if (!s) return null;
  try {
    const [numeric, currency] = stripCurrency(s);
    const amount = normalizeNumber(numeric);
    if (Number.isNaN(amount)) return null;
    return { amount, currency };
  } catch {
    return null;
  }
}

/** Parse a currency string to a plain number. Returns null on failure. */
export function parseAmount(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number") return value;
  const result = parseCurrency(value);
  return result?.amount ?? null;
}

/** Parse a currency string to number, returning 0.0 on failure. */
export function parseAmountOrZero(value: unknown): number {
  return parseAmount(value) ?? 0;
}
