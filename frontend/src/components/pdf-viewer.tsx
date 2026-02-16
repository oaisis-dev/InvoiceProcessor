"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import dynamic from "next/dynamic";
import { ChevronLeft, ChevronRight, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

// Dynamic imports with SSR disabled — required for react-pdf
// Configure worker inline during the import to avoid race conditions
const ReactPdfModule = dynamic(
  () =>
    import("react-pdf").then((m) => {
      m.pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url
      ).toString();
      return { default: m.Document };
    }),
  { ssr: false }
);
const Document = ReactPdfModule;

const Page = dynamic(
  () => import("react-pdf").then((m) => m.Page),
  { ssr: false }
);

interface PdfViewerProps {
  fileUrl: string | null;
  className?: string;
}

function PdfLoadingSkeleton() {
  return (
    <div className="flex flex-col items-center gap-4">
      <Skeleton className="aspect-[8.5/11] w-full max-w-[600px] rounded-lg" />
    </div>
  );
}

function PdfPlaceholder() {
  return (
    <div className="flex aspect-[8.5/11] w-full items-center justify-center rounded-lg border border-dashed border-muted-foreground/25 bg-muted/30">
      <div className="flex flex-col items-center gap-2 text-muted-foreground">
        <FileText className="size-12 opacity-40" aria-hidden="true" />
        <p className="text-sm font-medium">No PDF available</p>
        <p className="text-xs">The original document has not been uploaded yet.</p>
      </div>
    </div>
  );
}

export function PdfViewer({ fileUrl, className }: PdfViewerProps) {
  const [numPages, setNumPages] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [hasError, setHasError] = useState<boolean>(false);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);

  // Measure container width for responsive rendering
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        // Subtract border/padding (2px border each side)
        setContainerWidth(Math.floor(entry.contentRect.width));
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const onDocumentLoadSuccess = useCallback(
    ({ numPages: total }: { numPages: number }) => {
      setNumPages(total);
      setCurrentPage(1);
      setIsLoading(false);
      setHasError(false);
    },
    []
  );

  const onDocumentLoadError = useCallback(() => {
    setIsLoading(false);
    setHasError(true);
  }, []);

  const goToPreviousPage = useCallback(() => {
    setCurrentPage((prev) => Math.max(1, prev - 1));
  }, []);

  const goToNextPage = useCallback(() => {
    setCurrentPage((prev) => Math.min(numPages, prev + 1));
  }, [numPages]);

  if (!fileUrl) {
    return (
      <div className={cn("flex flex-col gap-4", className)}>
        <PdfPlaceholder />
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {hasError ? (
        <div className="flex aspect-[8.5/11] w-full items-center justify-center rounded-lg border border-dashed border-destructive/25 bg-destructive/5">
          <div className="flex flex-col items-center gap-2 text-destructive">
            <FileText className="size-12 opacity-40" aria-hidden="true" />
            <p className="text-sm font-medium">Failed to load PDF</p>
            <p className="text-xs text-muted-foreground">
              The document could not be loaded. It may be corrupted or inaccessible.
            </p>
          </div>
        </div>
      ) : (
        <>
          <div
            ref={containerRef}
            className="relative overflow-hidden rounded-lg border border-border bg-white"
          >
            {isLoading && <PdfLoadingSkeleton />}
            <Document
              file={fileUrl}
              onLoadSuccess={onDocumentLoadSuccess}
              onLoadError={onDocumentLoadError}
              loading={<PdfLoadingSkeleton />}
              className="flex justify-center"
            >
              {containerWidth > 0 && (
                <Page
                  pageNumber={currentPage}
                  width={containerWidth}
                  renderAnnotationLayer={false}
                  renderTextLayer={false}
                  loading={<PdfLoadingSkeleton />}
                />
              )}
            </Document>
          </div>

          {/* Page navigation */}
          {numPages > 0 && (
            <div className="flex items-center justify-center gap-3">
              <Button
                variant="outline"
                size="icon-sm"
                onClick={goToPreviousPage}
                disabled={currentPage <= 1}
                aria-label="Previous page"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="text-sm text-muted-foreground tabular-nums">
                Page {currentPage} of {numPages}
              </span>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={goToNextPage}
                disabled={currentPage >= numPages}
                aria-label="Next page"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
