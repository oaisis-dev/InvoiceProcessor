"use client";

import { useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { FileText } from "lucide-react";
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

  // Add a fullscreen button that directly calls the fullscreen plugin
  useEffect(() => {
    if (!fileUrl || !containerRef.current) return;
    let cancelled = false;

    const addFullscreenButton = async () => {
      let embedEl: EmbedPdfContainer | null = null;
      for (let i = 0; i < 50; i++) {
        embedEl = containerRef.current?.querySelector(
          "embedpdf-container",
        ) as EmbedPdfContainer | null;
        if (embedEl?._registryPromise) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      if (cancelled || !embedEl?._registryPromise) return;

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

    addFullscreenButton();
    return () => {
      cancelled = true;
    };
  }, [fileUrl]);

  if (!fileUrl) {
    return (
      <div className={cn("h-full", className)}>
        <PdfPlaceholder />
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
