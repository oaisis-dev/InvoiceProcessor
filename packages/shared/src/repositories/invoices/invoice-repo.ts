import type { SupabaseClientManager } from "../../db.js";
import { InvoiceStatus } from "../../enums.js";
import type { InvoiceRecord } from "../../models.js";

const TABLE = "invoices";

export class InvoiceRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async getById(invoiceId: string): Promise<InvoiceRecord | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("id", invoiceId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return toRecord(data);
  }

  async updateStatus(
    invoiceId: string,
    status: string,
    errorMessage?: string | null,
  ): Promise<void> {
    const payload: Record<string, unknown> = { status };
    if (errorMessage != null) {
      payload.error_message = errorMessage;
    }
    const { error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", invoiceId);
    if (error) throw error;
  }

  async updateProcessingStage(
    invoiceId: string,
    stage: string,
  ): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({ processing_stage: stage })
      .eq("id", invoiceId);
    if (error) throw error;
  }

  async storeRawText(
    invoiceId: string,
    rawText: string,
    confidence: number,
  ): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({
        raw_text: rawText,
        confidence_scores: { ocr: confidence },
      })
      .eq("id", invoiceId);
    if (error) throw error;
  }

  async storeExtractionResults(
    invoiceId: string,
    metadata: Record<string, unknown>,
    vendorName: string | null,
    invoiceNumber: string | null,
    invoiceDate: string | null,
    totalAmount: number | null,
  ): Promise<void> {
    const payload: Record<string, unknown> = { metadata };
    if (vendorName != null) payload.vendor_name = vendorName;
    if (invoiceNumber != null) payload.invoice_number = invoiceNumber;
    if (invoiceDate != null) payload.invoice_date = invoiceDate;
    if (totalAmount != null) payload.total_amount = totalAmount;
    const { error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", invoiceId);
    if (error) throw error;
  }

  async updateMetadata(
    invoiceId: string,
    updates: Record<string, unknown>,
  ): Promise<void> {
    const { data: row, error: fetchError } = await this.db.client
      .from(TABLE)
      .select("metadata")
      .eq("id", invoiceId)
      .maybeSingle();
    if (fetchError) throw fetchError;
    const current: Record<string, unknown> =
      (row?.metadata as Record<string, unknown>) ?? {};
    Object.assign(current, updates);
    const { error } = await this.db.client
      .from(TABLE)
      .update({ metadata: current })
      .eq("id", invoiceId);
    if (error) throw error;
  }

  /**
   * Phase 0b — narrow setter for OCR + parsing telemetry subtrees in metadata.
   * Replaces the ad-hoc metadata builder that SmartExtract used to run.
   *
   * Writes only `metadata.ocr` and `metadata.parsing`. All other keys
   * (`metadata.recommendations`, `.is_non_invoice`, `.document_verified`, etc.)
   * survive untouched. Read-modify-write within a single UPDATE.
   */
  async storeMetadataOcr(
    invoiceId: string,
    data: {
      ocr: Record<string, unknown>;
      parsing: Record<string, unknown>;
    },
  ): Promise<void> {
    const { data: row, error: fetchError } = await this.db.client
      .from(TABLE)
      .select("metadata")
      .eq("id", invoiceId)
      .maybeSingle();
    if (fetchError) throw fetchError;
    const current: Record<string, unknown> =
      (row?.metadata as Record<string, unknown>) ?? {};
    current.ocr = data.ocr;
    current.parsing = data.parsing;
    const { error } = await this.db.client
      .from(TABLE)
      .update({ metadata: current })
      .eq("id", invoiceId);
    if (error) throw error;
  }

  async updateProgress(invoiceId: string, progress: number): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({ progress })
      .eq("id", invoiceId);
    if (error) throw error;
  }

  async setProcessedAt(
    invoiceId: string,
    timestamp?: Date | null,
  ): Promise<void> {
    const ts = timestamp ?? new Date();
    const { error } = await this.db.client
      .from(TABLE)
      .update({ processed_at: ts.toISOString() })
      .eq("id", invoiceId);
    if (error) throw error;
  }

  /**
   * Approve an invoice — sets status, approved_by, and approved_at.
   */
  async approve(
    invoiceId: string,
    approvedBy: string,
  ): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({
        status: InvoiceStatus.approved,
        approved_by: approvedBy,
        approved_at: new Date().toISOString(),
      })
      .eq("id", invoiceId);
    if (error) throw error;
  }

  /**
   * Get org settings (auto_approve_threshold, etc.) for an invoice's org.
   */
  async getOrgSettings(
    invoiceId: string,
  ): Promise<{ auto_approve_threshold: number }> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("org_id")
      .eq("id", invoiceId)
      .single();
    if (error) throw error;

    const { data: org } = await this.db.client
      .from("organizations")
      .select("settings")
      .eq("id", data.org_id)
      .single();

    const settings = (org?.settings ?? {}) as Record<string, unknown>;
    return {
      auto_approve_threshold:
        typeof settings.auto_approve_threshold === "number"
          ? settings.auto_approve_threshold
          : 95,
    };
  }

  async insert(params: {
    invoiceId: string;
    orgId: string;
    originalFilename: string;
    storedPath: string;
    source: string;
    status?: string;
    locationId?: string | null;
    fileHash?: string | null;
    uploadedBy?: string | null;
    parentInvoiceId?: string | null;
    metadata?: Record<string, unknown> | null;
  }): Promise<void> {
    const now = new Date().toISOString();
    const payload: Record<string, unknown> = {
      id: params.invoiceId,
      org_id: params.orgId,
      original_filename: params.originalFilename,
      stored_path: params.storedPath,
      source: params.source,
      status: params.status ?? InvoiceStatus.queued,
      uploaded_at: now,
    };
    if (params.locationId != null) payload.location_id = params.locationId;
    if (params.fileHash != null) payload.file_hash = params.fileHash;
    if (params.uploadedBy != null) payload.uploaded_by = params.uploadedBy;
    if (params.parentInvoiceId != null) payload.parent_invoice_id = params.parentInvoiceId;
    if (params.metadata != null) payload.metadata = params.metadata;
    const { error } = await this.db.client.from(TABLE).insert(payload);
    if (error) throw error;
  }

  async findRecentByFileHash(
    orgId: string,
    locationId: string,
    fileHash: string,
    uploadedAfter: string,
  ): Promise<string | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("id")
      .eq("org_id", orgId)
      .eq("location_id", locationId)
      .eq("file_hash", fileHash)
      .gte("uploaded_at", uploadedAfter)
      .order("uploaded_at", { ascending: false })
      .limit(1);
    if (error) throw error;
    const rows = data ?? [];
    if (rows.length === 0) return null;
    return (rows[0] as Record<string, unknown>).id as string;
  }

  async updateHasTotalMismatch(
    invoiceId: string,
    hasMismatch: boolean,
  ): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({ has_total_mismatch: hasMismatch })
      .eq("id", invoiceId);
    if (error) throw error;
  }

  async updateNonInvoiceFlag(
    invoiceId: string,
    isNonInvoice: boolean,
  ): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({ is_non_invoice: isNonInvoice })
      .eq("id", invoiceId);
    if (error) throw error;
  }

  async storeRawExtraction(
    invoiceId: string,
    rawExtraction: Record<string, unknown>,
  ): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({ raw_extraction: rawExtraction })
      .eq("id", invoiceId);
    if (error) throw error;
  }

  async storeNormalizationResults(
    invoiceId: string,
    normalizedDocument: Record<string, unknown>,
    normalizationStatus: string,
    configVersion?: number | null,
    promotedColumns?: Record<string, unknown> | null,
  ): Promise<void> {
    const payload: Record<string, unknown> = {
      normalized_document: normalizedDocument,
      normalization_status: normalizationStatus,
    };
    if (configVersion != null) {
      payload.normalized_with_config_version = configVersion;
    }
    if (promotedColumns) {
      for (const [col, value] of Object.entries(promotedColumns)) {
        payload[col] = value;
      }
    }
    const { error } = await this.db.client
      .from(TABLE)
      .update(payload)
      .eq("id", invoiceId);
    if (error) throw error;
  }

  async findDuplicates(
    orgId: string,
    vendorName: string,
    invoiceNumber: string,
    excludeId: string,
  ): Promise<InvoiceRecord[]> {
    const safeVendor = vendorName.replace(/%/g, "\\%").replace(/_/g, "\\_");
    const safeNumber = invoiceNumber
      .replace(/%/g, "\\%")
      .replace(/_/g, "\\_");
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .ilike("vendor_name", safeVendor)
      .ilike("invoice_number", safeNumber)
      .neq("id", excludeId)
      .neq("status", "cancelled");
    if (error) throw error;
    return (data ?? []).map(toRecord);
  }

  async updateDuplicateStatus(
    invoiceId: string,
    status?: string | null,
    duplicateOf?: string | null,
    duplicateGroupId?: string | null,
  ): Promise<void> {
    const updates: Record<string, unknown> = {};
    if (status != null) updates.duplicate_status = status;
    if (duplicateOf != null) updates.duplicate_of = duplicateOf;
    if (duplicateGroupId != null) updates.duplicate_group_id = duplicateGroupId;
    if (Object.keys(updates).length === 0) return;
    const { error } = await this.db.client
      .from(TABLE)
      .update(updates)
      .eq("id", invoiceId);
    if (error) throw error;
  }

  async getDuplicateGroup(
    groupId: string,
  ): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select(
        "id, vendor_name, invoice_number, invoice_date, total_amount, status, source, duplicate_status, uploaded_at",
      )
      .eq("duplicate_group_id", groupId)
      .order("uploaded_at");
    if (error) throw error;
    return (data ?? []) as Record<string, unknown>[];
  }

  async advisoryLock(key: number): Promise<void> {
    const { error } = await this.db.client.rpc(
      "advisory_lock_invoice_dedup",
      { lock_key: key },
    );
    if (error) throw error;
  }

  async advisoryUnlock(key: number): Promise<void> {
    const { error } = await this.db.client.rpc(
      "advisory_unlock_invoice_dedup",
      { lock_key: key },
    );
    if (error) throw error;
  }
}

function toRecord(row: Record<string, unknown>): InvoiceRecord {
  return {
    id: row.id as string,
    org_id: row.org_id as string,
    status: row.status as string,
    source: row.source as string,
    original_filename: row.original_filename as string,
    stored_path: row.stored_path as string,
    file_hash: (row.file_hash as string) ?? null,
    location_id: (row.location_id as string) ?? null,
    processing_stage: (row.processing_stage as string) ?? null,
    vendor_name: (row.vendor_name as string) ?? null,
    invoice_number: (row.invoice_number as string) ?? null,
    invoice_date: (row.invoice_date as string) ?? null,
    total_amount: row.total_amount != null ? Number(row.total_amount) : null,
    metadata: (row.metadata as Record<string, unknown>) ?? {},
    raw_text: (row.raw_text as string) ?? null,
    confidence_scores:
      (row.confidence_scores as Record<string, unknown>) ?? null,
    error_message: (row.error_message as string) ?? null,
    progress: (row.progress as number) ?? 0,
    uploaded_at: (row.uploaded_at as string) ?? null,
    processed_at: (row.processed_at as string) ?? null,
    pdf_bytes: null,
    page_texts: [],
    page_confidences: [],
    duplicate_status: (row.duplicate_status as string) ?? "unchecked",
    duplicate_of: (row.duplicate_of as string) ?? null,
    duplicate_group_id: (row.duplicate_group_id as string) ?? null,
    has_total_mismatch: Boolean(row.has_total_mismatch ?? false),
    is_non_invoice: Boolean(row.is_non_invoice ?? false),
    raw_extraction: (row.raw_extraction as Record<string, unknown>) ?? {},
    normalized_document:
      (row.normalized_document as Record<string, unknown>) ?? {},
    normalization_status: (row.normalization_status as string) ?? "pending",
    normalized_with_config_version:
      (row.normalized_with_config_version as number) ?? null,
    needs_reexport: Boolean(row.needs_reexport ?? false),
    uploaded_by: (row.uploaded_by as string) ?? null,
    parent_invoice_id: (row.parent_invoice_id as string) ?? null,
  };
}
