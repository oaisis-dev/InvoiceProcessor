"use client";

/**
 * Shared preview-fetch + xlsx-download hook for /invoices/export.
 *
 * Lifted out of the old export-page-client (now fallback-table-preview.tsx)
 * so the new Univer-powered root can reuse the exact same request shape
 * and download flow — keeping preview == downloaded file invariant.
 *
 * The fallback table still has its own copy of the state machine because
 * it's also the error-fallback surface and needs to stay self-contained.
 */

import { useCallback, useRef, useState } from "react";
import { useMountEffect } from "@/hooks/use-mount-effect";

// ---------------------------------------------------------------------------
// Wire types (mirrors the preview branch of the route handler)
// ---------------------------------------------------------------------------

export interface PreviewColumn {
  field_key: string;
  display_name: string;
  section_type: "header" | "summary";
  value_type_code: string;
}

export interface PreviewCell {
  display: string;
  align: "right" | null;
}

export interface PreviewRow {
  invoice_id: string;
  cells: PreviewCell[];
  missing_extracted_data: boolean;
}

export interface PreviewLineItem {
  invoice_id: string;
  sort_order: number | null;
  item_code: string | null;
  description: string | null;
  quantity: number | null;
  size: string | null;
  unit: string | null;
  unit_price: number | null;
  extended_price: number | null;
  tax_amount: number | null;
  category: string | null;
  account: number | null;
  sub_account: number | null;
}

export interface PreviewInvoiceMeta {
  id: string;
  status: string | null;
  vendor_name: string | null;
  invoice_number: string | null;
}

export interface PreviewWarning {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface PreviewResponse {
  columns: PreviewColumn[];
  rows: PreviewRow[];
  invoices: PreviewInvoiceMeta[];
  line_items: PreviewLineItem[];
  warnings: PreviewWarning[];
  column_source: "org" | "system" | "default";
  counts: {
    requested: number;
    resolved: number;
    missing: number;
    inaccessible: number;
    line_items: number;
  };
}

export type PreviewFetchState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; data: PreviewResponse }
  | {
      status: "error";
      code: "UNAUTHORIZED" | "FORBIDDEN" | "NETWORK" | "SERVER";
      message: string;
    };

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

interface UsePreviewAndDownloadResult {
  state: PreviewFetchState;
  downloading: boolean;
  downloadError: string | null;
  refresh: () => Promise<void>;
  download: () => Promise<void>;
  clearDownloadError: () => void;
}

export function usePreviewAndDownload(
  ids: string[],
  prefetchedData?: PreviewResponse,
): UsePreviewAndDownloadResult {
  const [state, setState] = useState<PreviewFetchState>(
    prefetchedData
      ? { status: "success", data: prefetchedData }
      : { status: "idle" },
  );
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setState({ status: "loading" });
    setDownloadError(null);

    try {
      const res = await fetch("/api/invoices/export-selected", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, format: "preview" }),
        signal: ac.signal,
      });

      if (res.status === 401) {
        setState({
          status: "error",
          code: "UNAUTHORIZED",
          message: "Your session has expired. Please sign in again.",
        });
        return;
      }
      if (res.status === 403) {
        setState({
          status: "error",
          code: "FORBIDDEN",
          message: "You do not have permission to export invoices.",
        });
        return;
      }
      if (!res.ok) {
        let msg = `Failed to load preview (${res.status}).`;
        try {
          const body = (await res.json()) as { error?: { message?: string } };
          if (body?.error?.message) msg = body.error.message;
        } catch {
          /* ignore parse errors */
        }
        setState({ status: "error", code: "SERVER", message: msg });
        return;
      }

      const data = (await res.json()) as PreviewResponse;
      setState({ status: "success", data });
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      setState({
        status: "error",
        code: "NETWORK",
        message:
          "Could not reach the server. Check your connection and try again.",
      });
    }
  }, [ids]);

  const download = useCallback(async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadError(null);

    try {
      const isDark =
        typeof document !== "undefined" &&
        document.documentElement.classList.contains("dark");
      const res = await fetch("/api/invoices/export-selected", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids,
          format: "xlsx",
          theme: isDark ? "dark" : "light",
        }),
      });

      if (!res.ok) {
        let msg = `Download failed (${res.status}).`;
        try {
          const body = (await res.json()) as { error?: { message?: string } };
          if (body?.error?.message) msg = body.error.message;
        } catch {
          /* ignore */
        }
        setDownloadError(msg);
        return;
      }

      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition") ?? "";
      const match = cd.match(/filename="?([^"]+)"?/);
      const filename =
        match?.[1] ?? `invoices-${new Date().toISOString().slice(0, 10)}.xlsx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setDownloadError(
        "Download failed — the network request could not complete.",
      );
    } finally {
      setDownloading(false);
    }
  }, [ids, downloading]);

  useMountEffect(() => {
    // Skip client-side fetch if server already prefetched the data
    if (prefetchedData) return;
    void refresh();
    return () => abortRef.current?.abort();
  });

  return {
    state,
    downloading,
    downloadError,
    refresh,
    download,
    clearDownloadError: () => setDownloadError(null),
  };
}
