import { NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDocumentContentType } from "@/lib/invoice/document-kind";

const OCR_SERVICE_URL = process.env.OCR_SERVICE_URL;
const GCP_PROJECT_ID = process.env.GCP_PROJECT_ID;
const GCP_LOCATION = process.env.GCP_LOCATION ?? "us-central1";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const LOCAL_DISPATCHER_URL = process.env.LOCAL_DISPATCHER_URL;

interface ExtractedData {
  vendorName: string | null;
  totalAmount: number | null;
  currency: string | null;
  invoiceDate: string | null;
  invoiceNumber: string | null;
}

/**
 * POST /api/inbox/requeue
 *
 * Repairs email invoices that have bad/missing vendor or amount data:
 * 1. Copies the file from vault → invoices bucket (so OCR can reach it)
 * 2. Tries OCR service, then falls back to Gemini Flash for extraction
 * 3. Updates the invoice directly and sets status = ready_for_review
 *
 * No Pub/Sub. Works synchronously. Safe to call multiple times.
 */
export async function POST() {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;
  const admin = createAdminClient();

  console.log(`[inbox/requeue] env: OCR=${!!OCR_SERVICE_URL} GCP=${!!GCP_PROJECT_ID} GEMINI_KEY=${!!GEMINI_API_KEY}`);

  // Find email invoices with missing or bad classification data
  const { data: badInvoices, error: fetchError } = await context.supabase
    .from("invoices")
    .select("id, vendor_name, total_amount, stored_path, original_filename, status")
    .eq("source", "email")
    .neq("status", "approved")
    .or("total_amount.is.null,vendor_name.is.null,vendor_name.like.%@%,status.eq.failed");

  if (fetchError) {
    return NextResponse.json({ error: fetchError.message }, { status: 500 });
  }

  if (!badInvoices || badInvoices.length === 0) {
    return NextResponse.json({ fixed: 0, invoiceIds: [] });
  }

  console.log(`[inbox/requeue] repairing ${badInvoices.length} email invoices`);

  const fixedIds: string[] = [];

  for (const invoice of badInvoices) {
    const id = invoice.id as string;
    const originalPath = invoice.stored_path as string | null;
    const filename = (invoice.original_filename as string | null) ?? "invoice.pdf";

    if (!originalPath) continue;

    // Step 1: download the PDF (works because the preview viewer can already load it)
    const pdfBytes = await downloadFromAnyBucket(originalPath, admin);
    if (!pdfBytes) {
      console.warn(`[inbox/requeue] could not download ${originalPath} for ${id}`);
      continue;
    }

    // Step 2: ensure file is in invoices bucket so OCR service can reach it
    let ocrPath = originalPath;
    if (!originalPath.startsWith("invoices/")) {
      const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
      const targetPath = `invoices/${id}/${safeFilename}`;
      const contentType = getDocumentContentType({ storedPath: originalPath, originalFilename: filename });
      const { error: uploadErr } = await admin.storage
        .from("invoices")
        .upload(targetPath, pdfBytes, { contentType, upsert: true });
      if (uploadErr) {
        console.error(`[inbox/requeue] copy to invoices failed for ${id}: ${uploadErr.message}`);
      } else {
        ocrPath = targetPath;
        console.log(`[inbox/requeue] copied ${id} → ${targetPath}`);
        await context.supabase
          .from("invoices")
          .update({ stored_path: targetPath })
          .eq("id", id);
      }
    }

    // Step 3: extract vendor/amount — OCR service first, Gemini fallback
    let extracted: ExtractedData = { vendorName: null, totalAmount: null, currency: null, invoiceDate: null, invoiceNumber: null };

    if (OCR_SERVICE_URL) {
      try {
        const ocr = await callOcrService(ocrPath);
        console.log(`[inbox/requeue] OCR ${id}: ${ocr ? `vendor="${ocr.vendorName}" amount=${ocr.totalAmount}` : "null"}`);
        if (ocr) extracted = ocr;
      } catch (err) {
        console.warn(`[inbox/requeue] OCR failed for ${id}:`, err);
      }
    }

    if (!extracted.vendorName && !extracted.totalAmount) {
      if (GCP_PROJECT_ID) {
        try {
          const gemini = await classifyWithGemini(pdfBytes, filename, { vertexai: true, project: GCP_PROJECT_ID, location: GCP_LOCATION });
          console.log(`[inbox/requeue] Gemini(vertex) ${id}: ${gemini ? `vendor="${gemini.vendorName}" amount=${gemini.totalAmount}` : "null"}`);
          if (gemini) extracted = gemini;
        } catch (err) {
          console.warn(`[inbox/requeue] Gemini(vertex) failed for ${id}:`, err);
        }
      }

      if (!extracted.vendorName && !extracted.totalAmount && GEMINI_API_KEY) {
        try {
          const gemini = await classifyWithGemini(pdfBytes, filename, { apiKey: GEMINI_API_KEY });
          console.log(`[inbox/requeue] Gemini(api-key) ${id}: ${gemini ? `vendor="${gemini.vendorName}" amount=${gemini.totalAmount}` : "null"}`);
          if (gemini) extracted = gemini;
        } catch (err) {
          console.warn(`[inbox/requeue] Gemini(api-key) failed for ${id}:`, err);
        }
      }
    }

    // Step 4: update invoice record — always set ready_for_review
    const now = new Date().toISOString();
    const updates: Record<string, unknown> = {
      status: "ready_for_review",
      progress: 100,
      error_message: null,
      processed_at: now,
    };
    if (extracted.vendorName) updates.vendor_name = extracted.vendorName;
    if (extracted.totalAmount != null) updates.total_amount = extracted.totalAmount;
    if (extracted.currency) updates.currency = extracted.currency;
    if (extracted.invoiceDate) updates.invoice_date = extracted.invoiceDate;
    if (extracted.invoiceNumber) updates.invoice_number = extracted.invoiceNumber;

    const { error: updateErr } = await context.supabase
      .from("invoices")
      .update(updates)
      .eq("id", id);

    if (!updateErr) {
      fixedIds.push(id);
      console.log(`[inbox/requeue] updated ${id}: vendor="${extracted.vendorName}" amount=${extracted.totalAmount}`);

      // Step 5: fire activity event so the dispatcher creates user_notifications
      try {
        const { data: eventId } = await admin.rpc("append_activity_event", {
          p_org_id: context.orgId,
          p_actor_user_id: null,
          p_event_type: "invoice.ready_for_review",
          p_category: "invoice",
          p_severity: "info",
          p_resource_type: "invoice",
          p_resource_id: id,
          p_notification_policy: "uploader_or_managers",
          p_payload: {
            vendor_name: extracted.vendorName ?? "Unknown vendor",
            total: extracted.totalAmount,
          },
          p_dedupe_key: `requeue:ready:${id}`,
        });

        if (eventId && LOCAL_DISPATCHER_URL) {
          // Bridge: call local dispatcher directly (same pattern as invoice worker bridge)
          const envelope = {
            message: {
              data: Buffer.from(JSON.stringify({ activity_event_id: eventId })).toString("base64"),
            },
          };
          fetch(`${LOCAL_DISPATCHER_URL.replace(/\/$/, "")}/dispatch`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(envelope),
          }).catch((err) => {
            console.warn("[inbox/requeue] local dispatcher bridge failed:", err instanceof Error ? err.message : err);
          });
        }
      } catch (err) {
        console.warn(`[inbox/requeue] activity event failed for ${id}:`, err);
      }
    }
  }

  return NextResponse.json({ fixed: fixedIds.length, invoiceIds: fixedIds });
}

async function downloadFromAnyBucket(
  storedPath: string,
  admin: ReturnType<typeof createAdminClient>,
): Promise<Buffer | null> {
  const buckets = storedPath.startsWith("invoices/") ? ["invoices"] : ["vault", "invoices"];
  for (const bucket of buckets) {
    const { data } = await admin.storage.from(bucket).download(storedPath);
    if (data) return Buffer.from(await data.arrayBuffer());
  }
  return null;
}

async function callOcrService(filePath: string): Promise<ExtractedData | null> {
  const res = await fetch(`${OCR_SERVICE_URL}/parse-and-extract`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ file_path: filePath, strategy: "fast", max_passes: 1 }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    console.warn(`[inbox/requeue] OCR service ${res.status} for path=${filePath}`);
    return null;
  }
  const data = (await res.json()) as { invoices?: { canonical?: { details?: Record<string, unknown> } }[] };
  const details = data.invoices?.[0]?.canonical?.details;
  if (!details) return null;
  return {
    vendorName: (details.vendor_name as string) ?? null,
    totalAmount: typeof details.total_amount === "number" ? details.total_amount : null,
    currency: (details.currency as string) ?? null,
    invoiceDate: (details.invoice_date as string) ?? null,
    invoiceNumber: (details.invoice_number as string) ?? null,
  };
}

type GeminiConfig =
  | { vertexai: true; project: string; location: string }
  | { apiKey: string };

async function classifyWithGemini(
  pdfBytes: Buffer,
  filename: string,
  config: GeminiConfig,
): Promise<ExtractedData | null> {
  if (filename.toLowerCase().endsWith(".docx")) return null;

  const { GoogleGenAI } = await import("@google/genai");
  const ai = "apiKey" in config
    ? new GoogleGenAI({ apiKey: config.apiKey })
    : new GoogleGenAI({ vertexai: true, project: config.project, location: config.location });

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Analyze this invoice PDF. Respond with ONLY valid JSON (no markdown, no explanation):
{"vendor_name":"string or null","total_amount":number or null,"currency":"USD/EUR/etc or null","invoice_date":"YYYY-MM-DD or null","invoice_number":"string or null"}
Extract the vendor/seller company name, final total amount, currency code, date, and invoice number.`,
          },
          { inlineData: { mimeType: "application/pdf", data: pdfBytes.toString("base64") } },
        ],
      },
    ],
  });

  const rawText = response.text ?? "";
  const text = rawText.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  if (!text) {
    console.warn("[inbox/requeue] Gemini returned empty response");
    return null;
  }
  const parsed = JSON.parse(text);

  return {
    vendorName: parsed.vendor_name ?? null,
    totalAmount: typeof parsed.total_amount === "number" ? parsed.total_amount : null,
    currency: parsed.currency ?? null,
    invoiceDate: parsed.invoice_date ?? null,
    invoiceNumber: parsed.invoice_number ?? null,
  };
}
