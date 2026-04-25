/**
 * Invoice classifier and extractor.
 *
 * After a PDF is uploaded to Supabase Storage, this module calls the
 * OCR service to extract structured invoice data (vendor, amount, date, etc.).
 *
 * Falls back to Gemini Flash if the OCR service is unavailable.
 */

export interface ClassificationResult {
  isInvoice: boolean;
  vendorName: string | null;
  totalAmount: number | null;
  currency: string | null;
  invoiceDate: string | null;
  invoiceNumber: string | null;
  /**
   * Non-null when the classifier couldn't reach / parse a response from
   * any extraction backend (OCR service + Gemini fallback both failed,
   * or fallback was skipped for a .docx file). The caller should mark
   * the attachment with a distinct "deferred" / "classification_failed"
   * status rather than rendering the null vendor/amount as if it were
   * the genuine extraction output.
   *
   * null means classification ran to completion — the nulls on the
   * other fields are real ("no vendor detected"), not infrastructural.
   */
  error: string | null;
}

// OCR service's default port moved 8080 → 8081 with the sidecar rework so
// the worker-invoice can host it as a multi-container sibling. Local dev
// workflow: `uvicorn src.main:app --port 8081` + no OCR_SERVICE_URL set.
const OCR_SERVICE_URL = process.env.OCR_SERVICE_URL || "http://localhost:8081";

/**
 * Call the OCR service to extract invoice data from an uploaded PDF.
 * @param storagePath - The path in Supabase Storage (vault bucket)
 * @param filename - Original filename for logging
 */
export async function classifyInvoice(
  pdfBuffer: Buffer,
  filename: string,
  storagePath?: string,
): Promise<ClassificationResult> {
  let ocrError: string | null = null;

  // Try OCR service first if storagePath is available
  if (storagePath) {
    try {
      const result = await callOcrService(storagePath);
      if (result) return result;
      ocrError = "OCR service returned an empty extraction";
    } catch (err) {
      ocrError = err instanceof Error ? err.message : String(err);
      console.warn(`[invoice-classifier] OCR service failed for ${filename}, falling back to Gemini:`, err);
    }
  }

  // Fallback to Gemini Flash. If that also produces a provisional /
  // error result, stitch the OCR-side error context onto it so the
  // caller can see the underlying cause (e.g. "ConnectionRefused") in
  // the attachment's stashed error message.
  const fallback = await classifyWithGemini(pdfBuffer, filename);
  if (fallback.error && ocrError) {
    return { ...fallback, error: `${fallback.error}; ocr_error: ${ocrError}` };
  }
  if (!fallback.error && ocrError) {
    return { ...fallback, error: ocrError };
  }
  return fallback;
}

async function callOcrService(storagePath: string): Promise<ClassificationResult | null> {
  const res = await fetch(`${OCR_SERVICE_URL}/parse-and-extract`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      file_path: storagePath,
      strategy: "fast",
      max_passes: 1,
    }),
    signal: AbortSignal.timeout(90_000), // 90s timeout
  });

  if (!res.ok) {
    throw new Error(`OCR service returned ${res.status}: ${await res.text()}`);
  }

  // OCR service response shape (post-PR #74 / Phase 0b):
  //   { invoices: [ { raw, canonical: { details, line_items, ... }, quality, pages } ], ... }
  // Previously this code read `data.extraction` / `data.invoices[i].extraction`
  // — those keys don't exist anymore, so every call returned null and the
  // classifier silently fell through to the Gemini fallback (which on the
  // Gemini free tier quickly hit 429 RESOURCE_EXHAUSTED).
  interface RawDetails {
    vendor_name?: string;
    invoice_number?: string;
    invoice_date?: string;
    total_amount?: number;
    currency?: string;
  }
  const data = (await res.json()) as {
    invoices?: { canonical?: { details?: RawDetails } }[];
  };
  const details: RawDetails | undefined = data.invoices?.[0]?.canonical?.details;

  if (!details) {
    return null;
  }

  const hasInvoiceFields = !!(
    details.total_amount != null ||
    details.vendor_name ||
    details.invoice_number
  );

  return {
    isInvoice: hasInvoiceFields,
    vendorName: details.vendor_name ?? null,
    totalAmount: details.total_amount ?? null,
    currency: details.currency ?? null,
    invoiceDate: details.invoice_date ?? null,
    invoiceNumber: details.invoice_number ?? null,
    error: null,
  };
}

async function classifyWithGemini(
  pdfBuffer: Buffer,
  filename: string,
): Promise<ClassificationResult> {
  // Gemini Flash can't ingest .docx directly; the OCR service converts
  // .docx → PDF before extraction, so if we fall through to this path
  // for a .docx file the OCR service call must have failed. Rather than
  // crash on the hardcoded PDF mimeType, return a provisional result and
  // let the main pipeline re-attempt extraction via its own OCR call.
  if (filename.toLowerCase().endsWith(".docx")) {
    console.warn(
      "[invoice-classifier] Skipping Gemini fallback for .docx — deferring to main pipeline",
    );
    return {
      isInvoice: true,
      vendorName: null,
      totalAmount: null,
      currency: null,
      invoiceDate: null,
      invoiceNumber: null,
      error: "Gemini fallback skipped for .docx input",
    };
  }

  const project = process.env.GCP_PROJECT_ID;
  const location = process.env.GCP_LOCATION || "us-central1";
  if (!project) {
    console.warn("[invoice-classifier] No GCP_PROJECT_ID, skipping classification");
    return {
      isInvoice: true,
      vendorName: null,
      totalAmount: null,
      currency: null,
      invoiceDate: null,
      invoiceNumber: null,
      error: "No GCP_PROJECT_ID configured",
    };
  }

  try {
    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({ vertexai: true, project, location });
    const base64 = pdfBuffer.toString("base64");

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Analyze this PDF. Respond with ONLY valid JSON (no markdown):
{"is_invoice":true/false,"vendor_name":"string or null","total_amount":number or null,"currency":"USD/EUR/etc or null","invoice_date":"YYYY-MM-DD or null","invoice_number":"string or null"}
Rules: is_invoice=true for invoices/receipts/bills. Extract vendor/seller name, final total, currency (ISO 4217), date (YYYY-MM-DD).`,
            },
            {
              inlineData: {
                mimeType: "application/pdf",
                data: base64,
              },
            },
          ],
        },
      ],
    });

    const text = response.text?.trim() ?? "";
    const jsonStr = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    const parsed = JSON.parse(jsonStr);

    return {
      isInvoice: parsed.is_invoice === true,
      vendorName: parsed.vendor_name ?? null,
      totalAmount: typeof parsed.total_amount === "number" ? parsed.total_amount : null,
      currency: parsed.currency ?? null,
      invoiceDate: parsed.invoice_date ?? null,
      invoiceNumber: parsed.invoice_number ?? null,
      error: null,
    };
  } catch (err) {
    console.error("[invoice-classifier] Gemini classification failed:", err);
    return {
      isInvoice: true,
      vendorName: null,
      totalAmount: null,
      currency: null,
      invoiceDate: null,
      invoiceNumber: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
