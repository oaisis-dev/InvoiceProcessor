/**
 * Invoice classifier using Gemini Flash.
 *
 * After a PDF is uploaded to Supabase Storage, this module sends it to
 * Gemini to determine:
 *   1. Is this document an invoice/receipt/bill?
 *   2. If yes, extract: vendor_name, total_amount, currency, invoice_date
 *
 * Uses Gemini Flash for speed and cost efficiency.
 */

import { GoogleGenAI } from "@google/genai";

const MODEL = "gemini-2.0-flash";

export interface ClassificationResult {
  isInvoice: boolean;
  vendorName: string | null;
  totalAmount: number | null;
  currency: string | null;
  invoiceDate: string | null;
  invoiceNumber: string | null;
}

const PROMPT = `You are an invoice classifier. Analyze this PDF document and determine if it is an invoice, receipt, or bill.

Respond with ONLY a valid JSON object (no markdown, no code fences):

{
  "is_invoice": true/false,
  "vendor_name": "string or null",
  "total_amount": number or null,
  "currency": "USD/EUR/etc or null",
  "invoice_date": "YYYY-MM-DD or null",
  "invoice_number": "string or null"
}

Rules:
- is_invoice should be true for invoices, receipts, bills, statements, purchase orders, credit notes
- is_invoice should be false for contracts, marketing materials, newsletters, general documents
- Extract the vendor/seller name (not the buyer/customer)
- Extract the final total amount (including tax)
- Use ISO 4217 currency codes
- Use YYYY-MM-DD date format`;

export async function classifyInvoice(
  pdfBuffer: Buffer,
  filename: string,
): Promise<ClassificationResult> {
  const apiKey = process.env.OCR_GEMINI_API_KEY || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn("[invoice-classifier] No Gemini API key found, skipping classification");
    return {
      isInvoice: true, // assume yes if we can't classify
      vendorName: null,
      totalAmount: null,
      currency: null,
      invoiceDate: null,
      invoiceNumber: null,
    };
  }

  const ai = new GoogleGenAI({ apiKey });

  try {
    const base64 = pdfBuffer.toString("base64");

    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [
        {
          role: "user",
          parts: [
            { text: PROMPT },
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

    // Strip markdown code fences if present
    const jsonStr = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");

    const parsed = JSON.parse(jsonStr);

    return {
      isInvoice: parsed.is_invoice === true,
      vendorName: parsed.vendor_name ?? null,
      totalAmount: typeof parsed.total_amount === "number" ? parsed.total_amount : null,
      currency: parsed.currency ?? null,
      invoiceDate: parsed.invoice_date ?? null,
      invoiceNumber: parsed.invoice_number ?? null,
    };
  } catch (err) {
    console.error("[invoice-classifier] Classification failed:", err);
    // Default to treating as invoice so we don't lose documents
    return {
      isInvoice: true,
      vendorName: null,
      totalAmount: null,
      currency: null,
      invoiceDate: null,
      invoiceNumber: null,
    };
  }
}
