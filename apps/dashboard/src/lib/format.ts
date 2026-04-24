// ---------------------------------------------------------------------------
// Formatting utilities for display values.
// All functions handle null/undefined gracefully, returning an em-dash.
//
// Two families live here:
//
//   Legacy (hardcoded US):
//     formatDate("2026-01-15")       → "Jan 15, 2026"   (compact pretty date)
//     formatCurrency(1234.5)         → "$1,234.50"
//
//   Phase 10 (settings-driven):
//     formatDateWith(date, settings) → "2026-01-15" | "15/01/2026" | ...
//     formatNumberWith(n, settings)  → applies decimal + thousands separators
//     formatCurrencyWith(n, settings, currencyCode)
//
// Migrate call sites to the `With` variants by threading org settings via
// the OrgFormatProvider (client) or `getOrgFormatSettings` (server). Call
// sites not yet migrated keep rendering the legacy pretty format — safe,
// just ignores the org's format preference.
// ---------------------------------------------------------------------------

import type { OrgFormatSettings } from "@/lib/settings/format-settings";

const DASH = "\u2014"; // em-dash

const currencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Cache formatters by currency code to avoid re-creating on every call
const currencyFormatterCache = new Map<string, Intl.NumberFormat>();

function getFormatter(currencyCode: string): Intl.NumberFormat {
  let fmt = currencyFormatterCache.get(currencyCode);
  if (!fmt) {
    try {
      fmt = new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: currencyCode,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    } catch {
      // Invalid currency code — fall back to USD
      fmt = currencyFormatter;
    }
    currencyFormatterCache.set(currencyCode, fmt);
  }
  return fmt;
}

// Calendar dates (invoice_date, due_date, etc.) are rendered in UTC so the
// value stays stable regardless of the viewer's timezone — matches what's
// printed on the invoice PDF. Timestamps (created_at, "2 hours ago") flow
// through dateTimeFormatter / formatRelativeTime and correctly use local tz.
const dateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/**
 * Format a numeric amount as currency.
 * Defaults to USD if no currency code is provided.
 * Returns "$1,234.56" or an em-dash for null/undefined.
 */
export function formatCurrency(
  amount: number | null | undefined,
  currencyCode?: string | null,
): string {
  if (amount == null) return DASH;
  const fmt = currencyCode ? getFormatter(currencyCode) : currencyFormatter;
  return fmt.format(amount);
}

/**
 * Extract the effective currency code from an invoice's detected_settings.
 * Returns undefined if no currency was detected (caller can pass through to
 * formatCurrency which will default to USD).
 */
export function getInvoiceCurrency(invoice: {
  detected_settings?: Record<string, string> | null;
}): string | undefined {
  return invoice.detected_settings?.currency_code ?? undefined;
}

/**
 * Format an ISO date string as a short date.
 * Returns "Jan 15, 2026 UTC" or an em-dash for null/undefined.
 */
export function formatDate(date: string | null | undefined): string {
  if (!date) return DASH;
  const parsed = new Date(date);
  if (isNaN(parsed.getTime())) return DASH;
  return `${dateFormatter.format(parsed)} UTC`;
}

/**
 * Format an ISO date string as date + time.
 * Returns "Jan 15, 2026 2:34 PM" or an em-dash for null/undefined.
 */
export function formatDateTime(date: string | null | undefined): string {
  if (!date) return DASH;
  const parsed = new Date(date);
  if (isNaN(parsed.getTime())) return DASH;
  return dateTimeFormatter.format(parsed);
}

// ---------------------------------------------------------------------------
// Phase 10 — settings-aware formatters.
//
// These are the primary functions going forward. The hardcoded-US helpers
// above now delegate here with DEFAULT_FORMAT_SETTINGS, so any call site that
// hasn't been migrated yet still renders correctly.
// ---------------------------------------------------------------------------

/**
 * Format a date using the org's selected `date_display_format`.
 *
 * Supported tokens: YYYY, MM, DD, DOT/SLASH/DASH separators. Defaults to
 * YYYY-MM-DD (ISO) when the setting is unrecognised or "auto" — auto-detect
 * is a post-v1 feature, no client-side locale sniffing.
 */
export function formatDateWith(
  date: string | null | undefined,
  settings: OrgFormatSettings,
): string {
  if (!date) return DASH;
  const parsed = new Date(date);
  if (isNaN(parsed.getTime())) return DASH;
  // UTC getters so calendar dates render stably regardless of viewer tz.
  const y = parsed.getUTCFullYear();
  const m = String(parsed.getUTCMonth() + 1).padStart(2, "0");
  const d = String(parsed.getUTCDate()).padStart(2, "0");
  const pattern = settings.date_display_format;
  // Recognised patterns are taken from format_options rows. Anything else
  // (including "auto") falls back to ISO — we never guess.
  let formatted: string;
  switch (pattern) {
    case "MM/DD/YYYY":
      formatted = `${m}/${d}/${y}`;
      break;
    case "DD/MM/YYYY":
      formatted = `${d}/${m}/${y}`;
      break;
    case "DD.MM.YYYY":
      formatted = `${d}.${m}.${y}`;
      break;
    case "YYYY/MM/DD":
      formatted = `${y}/${m}/${d}`;
      break;
    case "DD-MM-YYYY":
      formatted = `${d}-${m}-${y}`;
      break;
    case "MM-DD-YYYY":
      formatted = `${m}-${d}-${y}`;
      break;
    case "YYYY-MM-DD":
    default:
      formatted = `${y}-${m}-${d}`;
  }
  return `${formatted} UTC`;
}

/**
 * Apply the org's decimal + thousands separators to a numeric value. Two
 * fraction digits always (currency convention); call sites that want
 * integer-only display can pre-round.
 */
export function formatNumberWith(
  amount: number | null | undefined,
  settings: OrgFormatSettings,
  fractionDigits = 2,
): string {
  if (amount == null || isNaN(amount)) return DASH;
  const thousandsSep = settings.thousands_separator === "auto"
    ? ","
    : settings.thousands_separator;
  const decimalSep = settings.decimal_separator === "auto"
    ? "."
    : settings.decimal_separator;
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  const fixed = abs.toFixed(fractionDigits);
  const [intPart, fracPart] = fixed.split(".");
  const withThousands = intPart!.replace(
    /\B(?=(\d{3})+(?!\d))/g,
    thousandsSep || "",
  );
  return fracPart && fractionDigits > 0
    ? `${sign}${withThousands}${decimalSep}${fracPart}`
    : `${sign}${withThousands}`;
}

/**
 * Format a currency amount with the org's separators. Currency symbol comes
 * from the ISO code via `Intl.NumberFormat` (USD by default — multi-currency
 * is out of v1 scope; we only use Intl to look up the glyph). The actual
 * digit-grouping / decimal-separator output uses the org settings, not Intl.
 */
export function formatCurrencyWith(
  amount: number | null | undefined,
  settings: OrgFormatSettings,
  currencyCode?: string | null,
): string {
  if (amount == null || isNaN(amount)) return DASH;
  const code = currencyCode ?? "USD";
  // Look up the symbol from Intl once per currency; it'll be "$" / "€" / etc.
  let symbol = "$";
  try {
    const parts = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(0);
    symbol = parts.find((p) => p.type === "currency")?.value ?? "$";
  } catch {
    // Unknown currency code — fall back to $.
  }
  return `${symbol}${formatNumberWith(amount, settings, 2)}`;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/**
 * Format an ISO date string as a relative time expression.
 * Returns "2 hours ago", "just now", "3 days ago", etc.
 */
/** Alias for formatRelativeTime — matches common naming convention. */
export const formatDistanceToNow = formatRelativeTime;

export function formatRelativeTime(date: string): string {
  const parsed = new Date(date);
  if (isNaN(parsed.getTime())) return DASH;

  const diff = Date.now() - parsed.getTime();

  if (diff < 0) return "just now";
  if (diff < MINUTE) return "just now";
  if (diff < HOUR) {
    const minutes = Math.floor(diff / MINUTE);
    return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  }
  if (diff < DAY) {
    const hours = Math.floor(diff / HOUR);
    return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  }
  if (diff < WEEK) {
    const days = Math.floor(diff / DAY);
    return `${days} day${days === 1 ? "" : "s"} ago`;
  }
  if (diff < MONTH) {
    const weeks = Math.floor(diff / WEEK);
    return `${weeks} week${weeks === 1 ? "" : "s"} ago`;
  }
  if (diff < YEAR) {
    const months = Math.floor(diff / MONTH);
    return `${months} month${months === 1 ? "" : "s"} ago`;
  }
  const years = Math.floor(diff / YEAR);
  return `${years} year${years === 1 ? "" : "s"} ago`;
}
