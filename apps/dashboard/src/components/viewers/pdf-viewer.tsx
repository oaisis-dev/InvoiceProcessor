"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { FileText, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

const PDFViewer = dynamic(
  () => import("@embedpdf/react-pdf-viewer").then((m) => m.PDFViewer),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center bg-muted/30">
        <p className="text-sm text-muted-foreground animate-pulse">Loading PDF...</p>
      </div>
    ),
  }
);

interface PdfViewerProps {
  fileUrl: string | null;
  className?: string;
}

function PdfPlaceholder() {
  return (
    <div className="flex h-full w-full items-center justify-center border border-dashed border-muted-foreground/25 bg-muted/30">
      <div className="flex flex-col items-center gap-2 text-muted-foreground">
        <FileText className="size-12 opacity-40" aria-hidden="true" />
        <p className="text-sm font-medium">No PDF available</p>
        <p className="text-xs">The original document has not been uploaded yet.</p>
      </div>
    </div>
  );
}

function PdfUnavailable({ message }: { message: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-muted/30">
      <div className="flex flex-col items-center gap-2 px-6 text-center text-muted-foreground">
        <AlertCircle className="size-12 opacity-40" aria-hidden="true" />
        <p className="text-sm font-medium">PDF unavailable</p>
        <p className="max-w-sm text-xs">{message}</p>
      </div>
    </div>
  );
}

// Disable everything except zoom, page navigation, and search
const DISABLED_CATEGORIES = [
  "document",
  "annotation",
  "annotation-shape",
  "insert",
  "form",
  "redaction",
  "panel-sidebar",
  "panel-comment",
  "tools",
  "rotate",
];

type EmbedPdfContainer = HTMLElement & {
  _registryPromise?: Promise<{
    getPlugin: (name: string) => { provides: () => unknown };
  }>;
};

export function PdfViewer({ fileUrl, className }: PdfViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Preflight the URL before handing it to the PDF viewer. Avoids
  // "FPDF_LoadMemDocument failed" when the endpoint returns JSON/404 instead
  // of a PDF.
  useEffect(() => {
    if (!fileUrl) return;
    let cancelled = false;
    (async () => {
      setFetchError(null);
      try {
        const res = await fetch(fileUrl, { method: "HEAD" });
        if (cancelled) return;
        if (!res.ok) {
          setFetchError(
            res.status === 404
              ? "The document file could not be found in storage."
              : `Could not load PDF (HTTP ${res.status}).`,
          );
          return;
        }
        const ct = res.headers.get("content-type") ?? "";
        if (ct.includes("application/json") || ct.includes("text/")) {
          setFetchError("The document file is missing or in an unexpected format.");
        }
      } catch (err) {
        if (!cancelled) {
          setFetchError(
            err instanceof Error ? err.message : "Failed to reach document",
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fileUrl]);

  // Add a fullscreen button and move toolbar to bottom
  useEffect(() => {
    if (!fileUrl || !containerRef.current) return;
    let cancelled = false;
    const toolbarTimers: ReturnType<typeof setTimeout>[] = [];

    const customize = async () => {
      let embedEl: EmbedPdfContainer | null = null;
      for (let i = 0; i < 50; i++) {
        embedEl = containerRef.current?.querySelector(
          "embedpdf-container",
        ) as EmbedPdfContainer | null;
        if (embedEl?._registryPromise) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      if (cancelled || !embedEl?._registryPromise) return;

      // Move toolbar to bottom by injecting CSS into Shadow DOM
      const moveToolbar = () => {
        if (!containerRef.current) return false;
        const embedEl = containerRef.current.querySelector("embedpdf-container");
        const shadow = embedEl?.shadowRoot;
        if (!shadow) return false;

        const toolbar = shadow.querySelector('[data-epdf-i="main-toolbar"]');
        if (!toolbar || shadow.querySelector("#epdf-bottom-fix")) return false;

        // The toolbar and content are inside a wrapper div
        const wrapper = toolbar.parentElement;
        if (wrapper) {
          // Move toolbar after all siblings (to the end)
          wrapper.appendChild(toolbar);
          // Make wrapper flex-column so toolbar goes to bottom
          wrapper.style.display = "flex";
          wrapper.style.flexDirection = "column";
          wrapper.style.height = "100%";
          // Make the content area (the div that's NOT the toolbar) grow
          const content = wrapper.querySelector(':scope > div:not([data-epdf-i="main-toolbar"])');
          if (content instanceof HTMLElement) {
            content.style.flex = "1";
            content.style.minHeight = "0";
            content.style.overflow = "auto";
          }
        }

        // Also inject a style as insurance
        const style = document.createElement("style");
        style.id = "epdf-bottom-fix";
        style.textContent = `
          [data-epdf-i="main-toolbar"] { order: 999; border-bottom: none; border-top: 1px solid var(--border-default, #e5e5e5); }
          [data-epdf-i="main-toolbar"] [data-epdf-i="separator"] { display: none !important; }
          [data-epdf-i="main-toolbar"] > div[class*="border-l"],
          [data-epdf-i="main-toolbar"] > div[class*="border-r"],
          [data-epdf-i="main-toolbar"] div[class*="w-px"],
          [data-epdf-i="main-toolbar"] div[class*="h-full"][class*="w-px"],
          [data-epdf-i="main-toolbar"] hr { display: none !important; }
          [data-epdf-i="left-group"] > div[class*="w-px"],
          [data-epdf-i="left-group"] > div[class*="border"],
          [data-epdf-i="right-group"] > div[class*="w-px"],
          [data-epdf-i="right-group"] > div[class*="border"],
          [data-epdf-i="main-toolbar"] div:empty:not([data-epdf-i]):not([role]) { display: none !important; }
          [data-epdf-cat]:empty { display: none !important; }
          [data-epdf-cat][style*="display: none"] + hr,
          [data-epdf-cat][style*="display: none"] + [class*="border"],
          [data-epdf-cat]:empty + hr,
          [data-epdf-cat]:empty + [class*="border"] { display: none !important; }
          section:empty, div[data-epdf-cat]:not(:has(*:not(style))) { display: none !important; }
          hr:last-child, [class*="border-t"]:last-child:empty { display: none !important; }
          [data-epdf-cat*="document"] [class*="pb-"], [data-epdf-cat*="document"] [class*="mb-"] { padding-bottom: 0 !important; margin-bottom: 0 !important; }
          [data-epdf-cat*="document"] div:empty { display: none !important; }
          [data-epdf-cat*="document"] hr { display: none !important; }
          [data-epdf-cat*="document"] [style*="height"]:empty { display: none !important; }
          /* Remove extra whitespace at bottom of page-settings popover */
          [data-epdf-i="page-settings"] > *:last-child:empty,
          [data-epdf-i="page-settings"] > div:last-child:empty { display: none !important; }
          [data-epdf-i="page-settings"] { padding-bottom: 0 !important; }
          [role="dialog"] > *:last-child:empty,
          [role="listbox"] > *:last-child:empty { display: none !important; }
          [role="dialog"] section:empty, [role="dialog"] div:empty:not([role]):not([data-epdf-i]):not([class]) { display: none !important; }
          [role="dialog"] { padding-bottom: 0 !important; overflow: hidden !important; }
          [data-epdf-cat*="page-display"]:empty, [data-epdf-cat*="page-display"] > div:empty { display: none !important; }
        `;
        shadow.appendChild(style);

        return true;
      };

      // Retry until toolbar appears
      [100, 300, 600, 1000, 2000, 3000].forEach((ms) =>
        toolbarTimers.push(setTimeout(() => moveToolbar(), ms))
      );

      try {
        const registry = await embedEl._registryPromise;
        if (cancelled) return;

        const fullscreenPlugin = registry.getPlugin("fullscreen").provides() as {
          toggleFullscreen: () => void;
        };
        const commands = registry.getPlugin("commands").provides() as {
          registerCommand: (cmd: {
            id: string;
            label: string;
            icon: string;
            action: () => void;
          }) => void;
        };
        const ui = registry.getPlugin("ui").provides() as {
          getSchema: () => {
            toolbars: Record<
              string,
              { items: Array<{ id: string; items?: Array<{ id?: string }> }> }
            >;
          };
          mergeSchema: (schema: unknown) => void;
        };

        // Register a standalone command that toggles fullscreen directly
        // (not tied to the document menu category)
        commands.registerCommand({
          id: "custom.toggleFullscreen",
          label: "Fullscreen",
          icon: "fullscreen",
          action: () => fullscreenPlugin.toggleFullscreen(),
        });

        const schema = ui.getSchema();
        const toolbar = schema.toolbars["main-toolbar"];
        if (!toolbar) return;
        const items = JSON.parse(JSON.stringify(toolbar.items));
        const rightGroup = items.find(
          (item: { id: string; items?: Array<{ id?: string }> }) =>
            item.id === "right-group",
        );
        if (rightGroup?.items) {
          const alreadyHasBtn = rightGroup.items.some(
            (i: { id?: string }) => i.id === "fullscreen-button",
          );
          if (!alreadyHasBtn) {
            rightGroup.items.push({
              type: "command-button",
              id: "fullscreen-button",
              commandId: "custom.toggleFullscreen",
              variant: "icon",
            });
            ui.mergeSchema({
              toolbars: { "main-toolbar": { ...toolbar, items } },
            });
          }
        }
      } catch (err) {
        console.warn("Failed to add fullscreen button to PDF toolbar:", err);
      }
    };

    customize();
    return () => {
      cancelled = true;
      toolbarTimers.forEach(clearTimeout);
    };
  }, [fileUrl]);

  if (!fileUrl) {
    return (
      <div className={cn("h-full", className)}>
        <PdfPlaceholder />
      </div>
    );
  }

  if (fetchError) {
    return (
      <div className={cn("h-full", className)}>
        <PdfUnavailable message={fetchError} />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={cn(
        "h-full bg-background [&>div]:h-full [&_embedpdf-container]:h-full",
        className,
      )}
    >
      <PDFViewer
        key={fileUrl}
        config={{
          src: fileUrl,
          theme: { preference: "light" },
          tabBar: "never",
          disabledCategories: DISABLED_CATEGORIES,
        }}
      />
    </div>
  );
}
