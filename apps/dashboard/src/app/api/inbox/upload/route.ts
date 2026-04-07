import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const MAX_FILES = 25;
const ALLOWED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/avif",
];

const OCR_SERVICE_URL = process.env.OCR_SERVICE_URL;

type InboxClassificationResult = {
  isInvoice: boolean;
  vendorName: string | null;
  totalAmount: number | null;
  currency: string | null;
  invoiceDate: string | null;
  invoiceNumber: string | null;
};

async function classifyInboxFile(
  storagePath: string,
): Promise<InboxClassificationResult | null> {
  if (!OCR_SERVICE_URL) return null;

  const response = await fetch(`${OCR_SERVICE_URL}/parse-and-extract`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      file_path: storagePath,
      strategy: "fast",
      max_passes: 1,
    }),
    signal: AbortSignal.timeout(90_000),
  });

  if (!response.ok) {
    throw new Error(`OCR service returned ${response.status}: ${await response.text()}`);
  }

  const data = await response.json();
  const extraction = data?.extraction ?? data?.invoices?.[0]?.extraction;
  if (!extraction || typeof extraction !== "object") return null;

  return {
    isInvoice: Boolean(
      extraction.total_amount != null ||
      extraction.vendor_name ||
      extraction.invoice_number,
    ),
    vendorName:
      typeof extraction.vendor_name === "string" ? extraction.vendor_name : null,
    totalAmount:
      typeof extraction.total_amount === "number"
        ? extraction.total_amount
        : typeof extraction.subtotal === "number"
          ? extraction.subtotal
          : null,
    currency: typeof extraction.currency === "string" ? extraction.currency : null,
    invoiceDate:
      typeof extraction.invoice_date === "string" ? extraction.invoice_date : null,
    invoiceNumber:
      typeof extraction.invoice_number === "string" ? extraction.invoice_number : null,
  };
}

/**
 * POST /api/inbox/upload — upload files directly to the inbox.
 * Creates email_ingestion records with source='upload' and status='pending'.
 */
export async function POST(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: { message: "Expected multipart form data" } },
      { status: 400 },
    );
  }

  const files = formData.getAll("files") as File[];
  if (files.length === 0) {
    return NextResponse.json(
      { error: { message: "No files provided" } },
      { status: 400 },
    );
  }

  if (files.length > MAX_FILES) {
    return NextResponse.json(
      { error: { message: `Maximum ${MAX_FILES} files allowed per upload` } },
      { status: 400 },
    );
  }

  // Validate files
  for (const file of files) {
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: { message: `File "${file.name}" exceeds 5MB limit` } },
        { status: 400 },
      );
    }
    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json(
        { error: { message: `File "${file.name}" has unsupported type: ${file.type}` } },
        { status: 400 },
      );
    }
  }

  const created: string[] = [];

  for (const file of files) {
    // Create ingestion record with source='upload'
    const { data, error } = await context.supabase
      .from("email_ingestions")
      .insert({
        org_id: context.orgId,
        location_id: context.locationId,
        message_id: `upload_${crypto.randomUUID()}`,
        from_email: "upload",
        subject: file.name,
        status: "pending",
        source: "upload",
        display_name: file.name,
        content_type: file.type,
        attachment_count: 1,
      })
      .select("id")
      .single();

    if (error) {
      console.error(`Failed to create ingestion for ${file.name}:`, error.message);
      continue;
    }

    const ingestionId = (data as Record<string, unknown>).id as string;

    // Upload file to Supabase storage
    const storagePath = `${context.orgId}/inbox/${ingestionId}/${file.name}`;
    const arrayBuffer = await file.arrayBuffer();
    const { error: uploadError } = await context.supabase.storage
      .from("vault")
      .upload(storagePath, arrayBuffer, {
        contentType: file.type,
        upsert: false,
      });

    if (uploadError) {
      console.error(`Failed to upload ${file.name}:`, uploadError.message);
      // Update status to failed
      await context.supabase
        .from("email_ingestions")
        .update({ status: "failed", error_message: uploadError.message })
        .eq("id", ingestionId);
      continue;
    }

    // Create attachment record
    const attachmentId = crypto.randomUUID();
    await context.supabase
      .from("email_attachments")
      .insert({
        id: attachmentId,
        email_ingestion_id: ingestionId,
        filename: file.name,
        status: "queued",
        stored_path: storagePath,
      });

    const ingestionUpdate: Record<string, unknown> = {
      file_path: [storagePath],
      status: "processing",
    };
    const attachmentUpdate: Record<string, unknown> = {};

    try {
      const classification = await classifyInboxFile(storagePath);
      if (classification) {
        if (classification.vendorName) {
          ingestionUpdate.display_name = classification.vendorName;
          attachmentUpdate.vendor_name = classification.vendorName;
        }
        if (classification.totalAmount != null) {
          ingestionUpdate.amount = classification.totalAmount;
          attachmentUpdate.amount = classification.totalAmount;
        }
        if (classification.currency) {
          ingestionUpdate.currency = classification.currency;
          attachmentUpdate.currency = classification.currency;
        }
        if (classification.invoiceDate) {
          attachmentUpdate.invoice_date = classification.invoiceDate;
        }
        if (classification.invoiceNumber) {
          attachmentUpdate.invoice_number = classification.invoiceNumber;
        }
        attachmentUpdate.is_invoice = classification.isInvoice;
        ingestionUpdate.status = classification.isInvoice ? "completed" : "other";
      }
    } catch (classificationError) {
      console.error(`Failed to classify ${file.name}:`, classificationError);
    }

    await context.supabase
      .from("email_ingestions")
      .update(ingestionUpdate)
      .eq("id", ingestionId);

    if (Object.keys(attachmentUpdate).length > 0) {
      await context.supabase
        .from("email_attachments")
        .update(attachmentUpdate)
        .eq("id", attachmentId);
    }

    created.push(ingestionId);
  }

  return NextResponse.json({ created, count: created.length });
}
