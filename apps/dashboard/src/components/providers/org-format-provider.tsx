"use client";

/**
 * Phase 10 — client-side access to the org's display format preferences.
 *
 * The dashboard layout (server) fetches once via `getOrgFormatSettings()`
 * and seeds the context. Components that render dates or numbers consume
 * via `useOrgFormat()` — cheaper than per-component fetches and keeps
 * every surface in sync when settings change (a full page navigation
 * after PUT swaps the seed).
 */

import { createContext, useContext, useMemo, type ReactNode } from "react";
import {
  formatCurrencyWith,
  formatDateWith,
  formatNumberWith,
} from "@/lib/format";
import {
  DEFAULT_FORMAT_SETTINGS,
  type OrgFormatSettings,
} from "@/lib/settings/format-settings";

interface OrgFormatContextValue {
  settings: OrgFormatSettings;
  formatDate: (date: string | null | undefined) => string;
  formatNumber: (
    amount: number | null | undefined,
    fractionDigits?: number,
  ) => string;
  formatCurrency: (
    amount: number | null | undefined,
    currencyCode?: string | null,
  ) => string;
}

const OrgFormatContext = createContext<OrgFormatContextValue | null>(null);

export function OrgFormatProvider({
  value,
  children,
}: {
  value: OrgFormatSettings;
  children: ReactNode;
}) {
  const bound = useMemo<OrgFormatContextValue>(
    () => ({
      settings: value,
      formatDate: (date) => formatDateWith(date, value),
      formatNumber: (amount, fractionDigits) =>
        formatNumberWith(amount, value, fractionDigits),
      formatCurrency: (amount, currencyCode) =>
        formatCurrencyWith(amount, value, currencyCode),
    }),
    [value],
  );
  return (
    <OrgFormatContext.Provider value={bound}>
      {children}
    </OrgFormatContext.Provider>
  );
}

/**
 * Consume the org's format helpers. Outside the provider (e.g. marketing
 * pages), returns the documented defaults so rendering never breaks.
 */
export function useOrgFormat(): OrgFormatContextValue {
  const ctx = useContext(OrgFormatContext);
  if (ctx) return ctx;
  return {
    settings: DEFAULT_FORMAT_SETTINGS,
    formatDate: (date) => formatDateWith(date, DEFAULT_FORMAT_SETTINGS),
    formatNumber: (amount, fractionDigits) =>
      formatNumberWith(amount, DEFAULT_FORMAT_SETTINGS, fractionDigits),
    formatCurrency: (amount, currencyCode) =>
      formatCurrencyWith(amount, DEFAULT_FORMAT_SETTINGS, currencyCode),
  };
}
