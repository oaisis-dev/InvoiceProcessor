/**
 * HTTP client for the OCR service's `/convert/docx-to-pdf` endpoint.
 *
 * Used at ingestion time (email worker, dashboard upload) so Supabase
 * Storage only ever holds PDFs — the PDF viewer, extraction pipeline,
 * and any future readers stay on a single canonical format.
 *
 * The OCR service does the heavy lift (LibreOffice headless); this
 * module is just a thin wrapper so callers don't duplicate the
 * multipart-upload boilerplate.
 */

export class DocxConversionHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly detail: string,
  ) {
    super(`OCR /convert/docx-to-pdf failed: ${status} ${detail}`);
    this.name = "DocxConversionHttpError";
  }
}

export interface ConvertDocxOptions {
  /**
   * OCR service base URL — e.g. `http://localhost:8081` (local dev) or
   * `https://ocr-service-staging-xxx.run.app` (Cloud Run). Trailing
   * slash is tolerated.
   */
  ocrServiceUrl: string;

  /** Total time budget for the conversion request. Default 60s. */
  timeoutMs?: number;
}

/**
 * POST the .docx bytes to the OCR service, return the PDF bytes.
 *
 * Throws `DocxConversionHttpError` on non-2xx HTTP responses so callers
 * can surface a meaningful error (the service returns a JSON body with
 * the underlying LibreOffice stderr on failure).
 */
export async function convertDocxToPdfViaOcr(
  docxBytes: Uint8Array | ArrayBuffer | Buffer,
  filename: string,
  options: ConvertDocxOptions,
): Promise<Uint8Array> {
  const baseUrl = options.ocrServiceUrl.replace(/\/$/, "");
  const timeoutMs = options.timeoutMs ?? 60_000;

  // Blob wants a concrete ArrayBuffer — Uint8Array over SharedArrayBuffer
  // doesn't satisfy the strict BlobPart typing. Materialize a plain
  // ArrayBuffer slice so the FormData payload is well-typed.
  const bytesAsArrayBuffer =
    docxBytes instanceof ArrayBuffer
      ? docxBytes
      : new Uint8Array(docxBytes).slice().buffer;
  const blob = new Blob([bytesAsArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  const form = new FormData();
  form.append("file", blob, filename);

  const res = await fetch(`${baseUrl}/convert/docx-to-pdf`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    let detail = `status ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      // fall through — response body wasn't JSON
    }
    throw new DocxConversionHttpError(res.status, detail);
  }

  const pdfArrayBuffer = await res.arrayBuffer();
  return new Uint8Array(pdfArrayBuffer);
}

/**
 * Swap `.docx` for `.pdf` on a filename. Preserves any leading path
 * (caller is responsible for storage key construction; this is just
 * the user-visible filename).
 */
export function replaceDocxExtensionWithPdf(filename: string): string {
  if (filename.toLowerCase().endsWith(".docx")) {
    return `${filename.slice(0, -".docx".length)}.pdf`;
  }
  return filename;
}
