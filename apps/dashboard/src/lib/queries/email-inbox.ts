import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Invoice } from "@/types/database";
import type {
  EmailIngestionWithAttachments,
  EmailIngestionFilters,
  InboxCursorFilters,
} from "@/types/database";

const DEFAULT_PAGE = 1;
const DEFAULT_PER_PAGE = 25;
const DEFAULT_CURSOR_PAGE_SIZE = 30;
const OCR_SERVICE_URL = process.env.OCR_SERVICE_URL;

type InboxInvoiceSummary = Pick<
  Invoice,
  | "id"
  | "status"
  | "vendor_name"
  | "total_amount"
  | "raw_extraction"
  | "normalized_document"
  | "metadata"
>;

type OcrRefreshResult = {
  vendorName: string | null;
  totalAmount: number | null;
  currency: string | null;
  invoiceDate: string | null;
  invoiceNumber: string | null;
  isInvoice: boolean;
};

function getNestedRecord(
  record: Record<string, unknown> | null | undefined,
  key: string,
): Record<string, unknown> | null {
  const value = record?.[key];
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function getInvoiceDisplayAmount(invoice: InboxInvoiceSummary | null | undefined): number | null {
  if (!invoice) return null;
  if (invoice.total_amount != null) return invoice.total_amount;

  // Phase 0b: canonical invoice-level amounts live in normalized_document.details.
  // Legacy fallbacks (raw_extraction.summary/header, metadata["Invoice Information"])
  // are kept for rows predating migration 0057 until reprocessed.
  const details = getNestedRecord(invoice.normalized_document ?? null, "details");
  const rawSummary = getNestedRecord(invoice.raw_extraction ?? null, "summary");
  const rawHeader = getNestedRecord(invoice.raw_extraction ?? null, "header");
  const metadataInfo = getNestedRecord(invoice.metadata ?? null, "Invoice Information");

  const candidates = [
    details?.total_amount,
    details?.subtotal_amount,
    rawSummary?.total,
    rawHeader?.total_amount,
    rawHeader?.total,
    metadataInfo?.total,
    rawSummary?.subtotal,
    rawHeader?.subtotal,
    metadataInfo?.subtotal,
  ];

  for (const value of candidates) {
    if (typeof value === "number") return value;
  }

  return null;
}

async function classifyStoredPathWithOcr(
  storedPath: string,
): Promise<OcrRefreshResult | null> {
  if (!OCR_SERVICE_URL) return null;

  const response = await fetch(`${OCR_SERVICE_URL}/parse-and-extract`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      file_path: storedPath,
      strategy: "fast",
      max_passes: 1,
    }),
    signal: AbortSignal.timeout(90_000),
  });

  if (!response.ok) {
    // PDF may not exist in storage yet (e.g. failed upload) — skip silently
    if (response.status === 400 || response.status === 404) {
      console.warn(`[ocr] skipping ${storedPath}: ${response.status}`);
      return null;
    }
    throw new Error(`OCR service returned ${response.status}: ${await response.text()}`);
  }

  const data = await response.json();
  const extraction = data?.extraction ?? data?.invoices?.[0]?.extraction;
  if (!extraction || typeof extraction !== "object") return null;

  const totalAmount =
    typeof extraction.total_amount === "number"
      ? extraction.total_amount
      : typeof extraction.subtotal === "number"
        ? extraction.subtotal
        : null;

  return {
    vendorName:
      typeof extraction.vendor_name === "string" ? extraction.vendor_name : null,
    totalAmount,
    currency: typeof extraction.currency === "string" ? extraction.currency : null,
    invoiceDate:
      typeof extraction.invoice_date === "string" ? extraction.invoice_date : null,
    invoiceNumber:
      typeof extraction.invoice_number === "string" ? extraction.invoice_number : null,
    isInvoice: Boolean(
      totalAmount != null ||
      extraction.vendor_name ||
      extraction.invoice_number,
    ),
  };
}

/**
 * Verify the PDF exists in the vault bucket (where the OCR service reads from).
 * If only in the legacy "invoices" bucket, copy it to vault.
 */
async function ensureStoredPathAvailableForOcr(storedPath: string): Promise<void> {
  const adminClient = createAdminClient();

  const vaultDownload = await adminClient.storage.from("vault").download(storedPath);
  if (vaultDownload.data) return; // already in vault

  // Fallback: copy from legacy "invoices" bucket into vault
  const invoicesDownload = await adminClient.storage.from("invoices").download(storedPath);
  if (!invoicesDownload.data) {
    throw new Error(`Stored file not found in vault or invoices bucket: ${storedPath}`);
  }

  const buffer = await invoicesDownload.data.arrayBuffer();
  const { error } = await adminClient.storage.from("vault").upload(storedPath, buffer, {
    upsert: true,
    contentType: invoicesDownload.data.type || "application/pdf",
  });

  if (error) {
    throw new Error(`Failed to copy file into vault bucket: ${error.message}`);
  }
}

async function hydrateAttachmentInvoices(
  items: Record<string, unknown>[],
): Promise<Record<string, unknown>[]> {
  const supabase = await createServerClient();

  // ── Pass 1: hydrate by invoice_id (direct FK link) ──
  const invoiceIds = Array.from(
    new Set(
      items
        .map((item) => item.invoice_id)
        .filter((value): value is string => typeof value === "string" && value.length > 0),
    ),
  );

  const invoiceByIdMap = new Map<string, InboxInvoiceSummary>();
  if (invoiceIds.length > 0) {
    const { data, error } = await supabase
      .from("invoices")
      .select("id, status, vendor_name, total_amount, raw_extraction, normalized_document, metadata, stored_path")
      .in("id", invoiceIds);

    if (error) {
      throw new Error(`Failed to fetch linked invoices: ${error.message}`);
    }

    for (const row of (data ?? []) as (InboxInvoiceSummary & { stored_path?: string })[]) {
      invoiceByIdMap.set(row.id, row);
    }
  }

  // Apply invoice_id matches first
  let result = items.map((item) => {
    const invoiceId = item.invoice_id;
    if (typeof invoiceId !== "string") return item;
    return { ...item, invoice: invoiceByIdMap.get(invoiceId) ?? null };
  });

  // ── Pass 2: for items still missing invoice data, match by stored_path ──
  const unmatched = result.filter((item) => !item.invoice);
  const unmatchedPaths = unmatched
    .map((item) => item.stored_path)
    .filter((v): v is string => typeof v === "string" && v.length > 0);

  if (unmatchedPaths.length > 0) {
    const { data: matches, error: matchError } = await supabase
      .from("invoices")
      .select("id, status, vendor_name, total_amount, raw_extraction, normalized_document, metadata, stored_path")
      .in("stored_path", unmatchedPaths);

    if (!matchError && matches && matches.length > 0) {
      const invoiceByPathMap = new Map<string, InboxInvoiceSummary>();
      for (const row of matches as (InboxInvoiceSummary & { stored_path?: string })[]) {
        if (row.stored_path) invoiceByPathMap.set(row.stored_path, row);
      }

      result = result.map((item) => {
        if (item.invoice) return item;
        const storedPath = item.stored_path as string | undefined;
        if (!storedPath) return item;
        const invoice = invoiceByPathMap.get(storedPath);
        if (!invoice) return item;
        return { ...item, invoice, invoice_id: invoice.id };
      });
    }
  }

  return result;
}

async function enrichIncompleteInboxItems(
  items: Record<string, unknown>[],
): Promise<Record<string, unknown>[]> {
  if (!OCR_SERVICE_URL) return items;

  // Identify items that need OCR enrichment
  const toEnrich: { index: number; item: Record<string, unknown>; storedPath: string }[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!item) continue;

    const storedPath =
      typeof item.stored_path === "string" && item.stored_path.length > 0
        ? item.stored_path
        : null;
    if (!storedPath) continue;

    const invoice = (item.invoice as InboxInvoiceSummary | null | undefined) ?? null;

    // Skip items already hydrated from the invoices table
    if (invoice?.vendor_name || invoice?.total_amount != null) continue;

    const hasVendor =
      typeof item.vendor_name === "string" && item.vendor_name.trim().length > 0;
    const rawAmount = item.amount;
    const hasAmount =
      (typeof rawAmount === "number") ||
      (typeof rawAmount === "string" && rawAmount.trim() !== "" && !Number.isNaN(Number(rawAmount))) ||
      getInvoiceDisplayAmount(invoice) != null;

    if (hasVendor && hasAmount) continue;

    toEnrich.push({ index, item, storedPath });
  }

  if (toEnrich.length === 0) return items;

  const supabase = createAdminClient();
  const enrichedItems = [...items];

  // Run OCR enrichment in parallel (up to 5 concurrent)
  const BATCH_SIZE = 5;
  for (let batch = 0; batch < toEnrich.length; batch += BATCH_SIZE) {
    const chunk = toEnrich.slice(batch, batch + BATCH_SIZE);
    const results = await Promise.allSettled(
      chunk.map(async ({ index, item, storedPath }) => {
        await ensureStoredPathAvailableForOcr(storedPath);
        const classification = await classifyStoredPathWithOcr(storedPath);
        if (!classification) return;

        const attachmentUpdates: Record<string, unknown> = {
          is_invoice: classification.isInvoice,
        };
        const ingestionUpdates: Record<string, unknown> = {};

        if (classification.vendorName) {
          attachmentUpdates.vendor_name = classification.vendorName;
          ingestionUpdates.display_name = classification.vendorName;
        }
        if (classification.totalAmount != null) {
          attachmentUpdates.amount = classification.totalAmount;
          ingestionUpdates.amount = classification.totalAmount;
        }
        if (classification.currency) {
          attachmentUpdates.currency = classification.currency;
          ingestionUpdates.currency = classification.currency;
        }
        if (classification.invoiceDate) {
          attachmentUpdates.invoice_date = classification.invoiceDate;
        }
        if (classification.invoiceNumber) {
          attachmentUpdates.invoice_number = classification.invoiceNumber;
        }
        ingestionUpdates.status = classification.isInvoice ? "completed" : "other";

        // Persist to DB (best-effort — columns may not exist yet)
        supabase
          .from("email_attachments")
          .update(attachmentUpdates)
          .eq("id", item.id as string)
          .then(({ error: e }) => { if (e) console.warn("email_attachments update skipped:", e.message); });

        supabase
          .from("email_ingestions")
          .update(ingestionUpdates)
          .eq("id", item.email_ingestion_id as string)
          .then(({ error: e }) => { if (e) console.warn("email_ingestions update skipped:", e.message); });

        // Also update the linked invoice so vendor_name persists
        const invoiceId = item.invoice_id as string | null;
        if (invoiceId) {
          const invoiceUpdates: Record<string, unknown> = {};
          if (classification.vendorName) invoiceUpdates.vendor_name = classification.vendorName;
          if (classification.totalAmount != null) invoiceUpdates.total_amount = classification.totalAmount;
          if (classification.invoiceDate) invoiceUpdates.invoice_date = classification.invoiceDate;
          if (classification.invoiceNumber) invoiceUpdates.invoice_number = classification.invoiceNumber;
          if (Object.keys(invoiceUpdates).length > 0) {
            supabase
              .from("invoices")
              .update(invoiceUpdates)
              .eq("id", invoiceId)
              .then(({ error: e }) => { if (e) console.warn("invoice update skipped:", e.message); });
          }
        }

        enrichedItems[index] = {
          ...item,
          vendor_name: (attachmentUpdates.vendor_name as string | undefined) ?? (item.vendor_name as string | null) ?? null,
          amount: (attachmentUpdates.amount as number | undefined) ?? (item.amount as number | null) ?? null,
          currency: (attachmentUpdates.currency as string | undefined) ?? (item.currency as string | null) ?? null,
          invoice_date: (attachmentUpdates.invoice_date as string | undefined) ?? (item.invoice_date as string | null) ?? null,
          invoice_number: (attachmentUpdates.invoice_number as string | undefined) ?? (item.invoice_number as string | null) ?? null,
          is_invoice: (attachmentUpdates.is_invoice as boolean | undefined) ?? (item.is_invoice as boolean | null) ?? null,
          ingestion: {
            ...((item.ingestion as Record<string, unknown> | null) ?? {}),
            ...ingestionUpdates,
          },
        };
      }),
    );

    for (const result of results) {
      if (result.status === "rejected") {
        console.error("Failed to OCR-refresh inbox item", result.reason);
      }
    }
  }

  return enrichedItems;
}

/**
 * Fetch paginated email ingestion records with their attachments (offset-based).
 * Kept for backwards compatibility.
 */
export async function getEmailIngestions(
  filters: EmailIngestionFilters = {}
): Promise<{ data: EmailIngestionWithAttachments[]; count: number }> {
  const supabase = await createServerClient();

  const page = filters.page ?? DEFAULT_PAGE;
  const perPage = filters.perPage ?? DEFAULT_PER_PAGE;
  const from = (page - 1) * perPage;
  const to = from + perPage - 1;

  let query = supabase
    .from("email_ingestions")
    .select(
      "*, email_attachments(*, invoice:invoices(id, status, vendor_name))",
      { count: "exact" }
    )
    .order("created_at", { ascending: false })
    .range(from, to);

  if (filters.status) {
    query = query.eq("status", filters.status);
  }

  if (filters.search) {
    query = query.or(
      `from_email.ilike.%${filters.search}%,subject.ilike.%${filters.search}%`
    );
  }

  if (filters.dateFrom) {
    query = query.gte("created_at", filters.dateFrom);
  }

  if (filters.dateTo) {
    query = query.lte("created_at", filters.dateTo);
  }

  const { data, count, error } = await query;

  if (error) {
    throw new Error(
      `Failed to fetch email ingestions: ${error.message}`
    );
  }

  return {
    data: (data ?? []) as unknown as EmailIngestionWithAttachments[],
    count: count ?? 0,
  };
}

/**
 * Cursor-based paginated query for infinite scroll.
 * Returns items + nextCursor for the next page.
 */
export async function getEmailIngestionsCursor(
  filters: InboxCursorFilters = {}
): Promise<{
  data: EmailIngestionWithAttachments[];
  nextCursor: string | null;
}> {
  const supabase = await createServerClient();
  const pageSize = filters.pageSize ?? DEFAULT_CURSOR_PAGE_SIZE;
  const sort = filters.sort ?? "date";
  const order = filters.order ?? "asc";

  // Determine sort column and direction
  let sortColumn: string;
  let ascending: boolean;
  switch (sort) {
    case "alphabetical":
      sortColumn = "display_name";
      ascending = order === "asc";
      break;
    case "document_date":
      sortColumn = "received_at";
      ascending = order === "asc";
      break;
    default: // "date"
      sortColumn = "created_at";
      ascending = order === "asc";
      break;
  }

  let query = supabase
    .from("email_ingestions")
    .select(
      "*, email_attachments(*, invoice:invoices(id, status, vendor_name))"
    )
    .order(sortColumn, { ascending })
    .order("id", { ascending })
    .limit(pageSize + 1); // Fetch one extra to check for next page

  // Tab filter
  if (filters.tab === "other") {
    query = query.eq("status", "other");
  } else if (filters.tab === "all" || !filters.tab) {
    query = query.neq("status", "other");
  }

  // Status filter (overrides tab)
  if (filters.status) {
    query = query.eq("status", filters.status);
  }

  // Search
  if (filters.search) {
    query = query.or(
      `from_email.ilike.%${filters.search}%,subject.ilike.%${filters.search}%,display_name.ilike.%${filters.search}%`
    );
  }

  // Cursor-based pagination
  if (filters.cursor) {
    const [cursorDate, cursorId] = filters.cursor.split("|");
    if (cursorDate && cursorId) {
      if (ascending) {
        query = query.or(
          `${sortColumn}.gt.${cursorDate},and(${sortColumn}.eq.${cursorDate},id.gt.${cursorId})`
        );
      } else {
        query = query.or(
          `${sortColumn}.lt.${cursorDate},and(${sortColumn}.eq.${cursorDate},id.lt.${cursorId})`
        );
      }
    }
  }

  const { data, error } = await query;

  if (error) {
    throw new Error(
      `Failed to fetch email ingestions: ${error.message}`
    );
  }

  const items = (data ?? []) as unknown as EmailIngestionWithAttachments[];
  const hasMore = items.length > pageSize;
  const pageItems = hasMore ? items.slice(0, pageSize) : items;

  let nextCursor: string | null = null;
  if (hasMore && pageItems.length > 0) {
    const last = pageItems[pageItems.length - 1]!;
    const cursorValue =
      sortColumn === "display_name"
        ? last.display_name ?? last.created_at
        : sortColumn === "received_at"
          ? last.received_at ?? last.created_at
          : last.created_at;
    nextCursor = `${cursorValue}|${last.id}`;
  }

  return { data: pageItems, nextCursor };
}

const EXTENDED_SELECT =
  "id, invoice_id, filename, stored_path, status, created_at, email_ingestion_id, vendor_name, amount, currency, invoice_date, invoice_number, is_invoice, ingestion:email_ingestions!inner(id, org_id, from_email, subject, display_name, amount, currency, status, created_at, source)";
const BASE_SELECT =
  "id, invoice_id, filename, stored_path, status, created_at, email_ingestion_id, ingestion:email_ingestions!inner(id, org_id, from_email, subject, status, created_at)";

// Cache the probe result so we only check column existence once per server lifecycle
let _cachedSelectString: string | null = null;
function getSelectString(): string {
  // Always use extended — if columns don't exist, the query will fail and we
  // catch it in the main function.  This avoids an extra round-trip on every request.
  return _cachedSelectString ?? EXTENDED_SELECT;
}

/**
 * Fetch individual invoice attachments as flat list items for the inbox.
 * Each attachment becomes its own row with parent ingestion data.
 */
export async function getInboxAttachmentsCursor(
  filters: InboxCursorFilters = {}
): Promise<{
  data: Record<string, unknown>[];
  nextCursor: string | null;
}> {
  // Use admin client to bypass RLS location restrictions — the API route
  // already enforces Clerk auth and we scope by org_id explicitly.
  const supabase = filters.orgId ? createAdminClient() : await createServerClient();
  const pageSize = filters.pageSize ?? DEFAULT_CURSOR_PAGE_SIZE;
  const sort = filters.sort ?? "date";
  const order = filters.order ?? "asc";

  const selectString = getSelectString();

  let query = supabase
    .from("email_attachments")
    .select(selectString)
    .not("stored_path", "is", null)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(pageSize + 1);

  // Scope to org when using admin client (bypassing RLS)
  if (filters.orgId) {
    query = query.eq("ingestion.org_id" as never, filters.orgId) as typeof query;
  }

  // Search
  if (filters.search) {
    if (selectString === EXTENDED_SELECT) {
      query = query.or(
        `filename.ilike.%${filters.search}%,vendor_name.ilike.%${filters.search}%`
      );
    } else {
      query = query.ilike("filename", `%${filters.search}%`);
    }
  }

  // Cursor
  if (filters.cursor) {
    const [cursorDate, cursorId] = filters.cursor.split("|");
    if (cursorDate && cursorId) {
      query = query.or(
        `created_at.lt.${cursorDate},and(created_at.eq.${cursorDate},id.lt.${cursorId})`
      );
    }
  }

  let { data, error } = await query;

  // If extended columns don't exist, fall back to base select
  if (error && selectString === EXTENDED_SELECT) {
    _cachedSelectString = BASE_SELECT;
    let fallbackQuery = supabase
      .from("email_attachments")
      .select(BASE_SELECT)
      .not("stored_path", "is", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(pageSize + 1);
    if (filters.orgId) {
      fallbackQuery = fallbackQuery.eq("ingestion.org_id" as never, filters.orgId) as typeof fallbackQuery;
    }
    const fallback = await fallbackQuery;
    data = fallback.data as typeof data;
    error = fallback.error as typeof error;
  } else if (!error) {
    _cachedSelectString = EXTENDED_SELECT;
  }

  if (error) {
    throw new Error(`Failed to fetch inbox attachments: ${error.message}`);
  }

  const items = await hydrateAttachmentInvoices((data ?? []) as unknown as Record<string, unknown>[]);

  // OCR enrichment: fire-and-forget so page loads instantly.
  // Enriched data will be available on the next page load.
  if (OCR_SERVICE_URL) {
    enrichIncompleteInboxItems(items).catch((err) => {
      console.error("[inbox] enrichment error:", err);
    });
  }

  // Client-side sort since we need to sort by joined/computed fields
  items.sort((a, b) => {
    const ascending = order === "asc";
    let cmp = 0;

    if (sort === "alphabetical") {
      const aName = ((a.vendor_name as string) ?? (a.filename as string) ?? "").toLowerCase();
      const bName = ((b.vendor_name as string) ?? (b.filename as string) ?? "").toLowerCase();
      cmp = aName.localeCompare(bName);
    } else if (sort === "document_date") {
      // Use invoice_date from classification
      const aDate = (a.invoice_date as string) ?? (a.created_at as string);
      const bDate = (b.invoice_date as string) ?? (b.created_at as string);
      cmp = aDate.localeCompare(bDate);
    } else {
      // "date" — sort by email received date
      const aIngestion = a.ingestion as Record<string, unknown> | null;
      const bIngestion = b.ingestion as Record<string, unknown> | null;
      const aDate = (aIngestion?.created_at as string) ?? (a.created_at as string);
      const bDate = (bIngestion?.created_at as string) ?? (b.created_at as string);
      cmp = aDate.localeCompare(bDate);
    }

    return ascending ? cmp : -cmp;
  });

  const hasMore = items.length > pageSize;
  const pageItems = hasMore ? items.slice(0, pageSize) : items;

  let nextCursor: string | null = null;
  if (hasMore && pageItems.length > 0) {
    const last = pageItems[pageItems.length - 1]!;
    nextCursor = `${last.created_at}|${last.id}`;
  }

  return { data: pageItems, nextCursor };
}

/**
 * Fetch a single email ingestion by ID with all attachments and linked invoices.
 */
export async function getEmailIngestionById(
  id: string
): Promise<EmailIngestionWithAttachments | null> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("email_ingestions")
    .select(
      "*, email_attachments(*, invoice:invoices(id, status, vendor_name))"
    )
    .eq("id", id)
    .single();

  if (error) {
    if (error.code === "PGRST116") {
      return null;
    }
    throw new Error(
      `Failed to fetch email ingestion: ${error.message}`
    );
  }

  return data as unknown as EmailIngestionWithAttachments;
}
