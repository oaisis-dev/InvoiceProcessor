/**
 * NormalizeStep — canonicalise + promote + validate + emit recommendations.
 *
 * Phase 0b + 3 merged rewrite:
 *  - Input: reads `canonicalExtraction` + `lineItems` from in-memory StepContext
 *    (populated by SmartExtract). Falls back to legacy path for rows without
 *    step context.
 *  - Output: writes flat `normalized_document = {details, line_items}` via
 *    NormalizationEngine (ValueCaster idempotent pass-through + Projector).
 *  - No FieldMapper invocation on the hot path (class retained for post-v1 reuse).
 *  - No writes to org_term_recommendations — unbound labels surface live via
 *    the Configure Fields panel (Phase 6).
 *  - Folds validate.ts: emits `metadata.recommendations` with:
 *      * completeness warnings (soft-required fields missing)
 *      * header consistency (`subtotal + tax ≈ total`)
 *      * line-items-to-total (`Σ extended_price + tax + freight + shipping − discount ≈ total`)
 *  - `shouldRun` skips legacy rows tagged with `raw_extraction._legacy_shape`.
 *
 * Non-blocking: if normalization fails, invoice still reaches ready_for_review.
 */

import type {
  InvoiceRecord,
  InvoiceRepository,
  LineItem,
  LineItemRepository,
  NormalizationEngine,
  OrgCanonicalFieldRepository,
  OrgCategoryRepository,
  OrgCategoryRuleRepository,
  OrgConfig,
  OrgNormalizationSettingsRepository,
  OrgTermMappingRepository,
  SystemCanonicalFieldRepository,
  SystemCategoryRepository,
  SystemCategoryRuleRepository,
  SystemConfig,
  SystemNormalizationSettingsRepository,
  SystemTermMappingRepository,
} from "@invoiceprocessor/shared";

import type { StepContext } from "../pipeline/step-context.js";
import type { PipelineStep } from "../pipeline/step.js";

/** System config TTL in milliseconds (5 minutes). */
const SYSTEM_CONFIG_CACHE_TTL = 300_000;

const SOFT_REQUIRED_HEADER_FIELDS = [
  "invoice_number",
  "invoice_date",
  "vendor_name",
  "total_amount",
];

const MATH_TOLERANCE = 0.01;

export interface NormalizeStepDeps {
  invoiceRepo: InvoiceRepository;
  lineItemRepo: LineItemRepository;
  fieldRepo: OrgCanonicalFieldRepository;
  mappingRepo: OrgTermMappingRepository;
  categoryRepo: OrgCategoryRepository;
  ruleRepo: OrgCategoryRuleRepository;
  settingsRepo: OrgNormalizationSettingsRepository;
  sysFieldRepo?: SystemCanonicalFieldRepository | null;
  sysMappingRepo?: SystemTermMappingRepository | null;
  sysCategoryRepo?: SystemCategoryRepository | null;
  sysRuleRepo?: SystemCategoryRuleRepository | null;
  sysSettingsRepo?: SystemNormalizationSettingsRepository | null;
}

export class NormalizeStep implements PipelineStep {
  readonly stageName = "normalization";
  readonly progressWeight = 5;

  private readonly invoiceRepo: InvoiceRepository;
  private readonly lineItemRepo: LineItemRepository;
  private readonly fieldRepo: OrgCanonicalFieldRepository;
  private readonly mappingRepo: OrgTermMappingRepository;
  private readonly categoryRepo: OrgCategoryRepository;
  private readonly ruleRepo: OrgCategoryRuleRepository;
  private readonly settingsRepo: OrgNormalizationSettingsRepository;
  private readonly sysFieldRepo: SystemCanonicalFieldRepository | null;
  private readonly sysMappingRepo: SystemTermMappingRepository | null;
  private readonly sysCategoryRepo: SystemCategoryRepository | null;
  private readonly sysRuleRepo: SystemCategoryRuleRepository | null;
  private readonly sysSettingsRepo: SystemNormalizationSettingsRepository | null;
  private readonly engine: NormalizationEngine;
  private readonly stepContext: StepContext;

  private systemConfigCache: SystemConfig | null = null;
  private systemConfigLoadedAt = 0;

  constructor(
    deps: NormalizeStepDeps,
    engine: NormalizationEngine,
    stepContext: StepContext,
  ) {
    this.invoiceRepo = deps.invoiceRepo;
    this.lineItemRepo = deps.lineItemRepo;
    this.fieldRepo = deps.fieldRepo;
    this.mappingRepo = deps.mappingRepo;
    this.categoryRepo = deps.categoryRepo;
    this.ruleRepo = deps.ruleRepo;
    this.settingsRepo = deps.settingsRepo;
    this.sysFieldRepo = deps.sysFieldRepo ?? null;
    this.sysMappingRepo = deps.sysMappingRepo ?? null;
    this.sysCategoryRepo = deps.sysCategoryRepo ?? null;
    this.sysRuleRepo = deps.sysRuleRepo ?? null;
    this.sysSettingsRepo = deps.sysSettingsRepo ?? null;
    this.engine = engine;
    this.stepContext = stepContext;
  }

  async shouldRun(invoice: InvoiceRecord): Promise<boolean> {
    // Phase 0b: skip legacy rows tagged by migration 0057. Retroactive
    // re-normalisation stays out of v1; users re-upload to pick up latest config.
    const raw = invoice.raw_extraction as Record<string, unknown> | null;
    if (raw && raw._legacy_shape === true) return false;

    // Must have step context from SmartExtract (in-memory hand-off).
    if (!this.stepContext.has(invoice.id)) return false;

    if (invoice.normalization_status === "completed") {
      const orgVersion = await this.settingsRepo.getOrgConfigVersion(
        invoice.org_id,
      );
      const invoiceVersion = invoice.normalized_with_config_version ?? 0;
      return invoiceVersion < orgVersion;
    }
    return true;
  }

  async execute(invoice: InvoiceRecord): Promise<InvoiceRecord> {
    const ctx = this.stepContext.get(invoice.id);
    if (!ctx) {
      // Defensive: shouldRun guards this, but don't blow up if missing.
      invoice.normalization_status = "skipped";
      return invoice;
    }

    // --- Core normalize (engine + persist): failure here is fatal, mark failed.
    let normalizationCompleted = false;
    try {
      const orgConfig = await this.loadOrgConfig(invoice.org_id);
      const systemConfig = await this.loadSystemConfig();
      const configVersion = await this.settingsRepo.getOrgConfigVersion(
        invoice.org_id,
      );

      const result = this.engine.normalize(
        {
          details: ctx.canonicalExtraction.details as Record<string, unknown>,
          document_type: ctx.canonicalExtraction.document_type,
          is_invoice_confidence: ctx.canonicalExtraction.is_invoice_confidence,
        },
        ctx.lineItems as unknown as Record<string, unknown>[],
        orgConfig,
        systemConfig,
      );

      await this.invoiceRepo.storeNormalizationResults(
        invoice.id,
        result.normalized_document,
        "completed",
        configVersion,
        result.promoted_columns,
      );

      const existingItems = await this.lineItemRepo.getByInvoiceId(invoice.id);

      // If SmartExtract didn't persist line items (bug recovery) OR the
      // invoice lost its row count somehow, seed the table from the raw
      // canonical extraction in stepContext before applying normalization
      // updates. Otherwise Normalize silently drops rows whose updates
      // have no target (the classic slice(0, 0) = noop case).
      if (existingItems.length < ctx.lineItems.length) {
        const missingRows = ctx.lineItems
          .slice(existingItems.length)
          .map((canon, idx) => {
            const rawCanon = canon as unknown as Record<string, unknown>;
            const description =
              (canon.description?.toString().trim() as string | undefined) ||
              (canon.item_code?.toString().trim() as string | undefined) ||
              null;
            const rawAmount = rawCanon.amount;
            const extendedPrice =
              canon.extended_price ??
              (typeof rawAmount === "number" ? rawAmount : null);
            return {
              description,
              quantity: canon.quantity,
              unit_price: canon.unit_price,
              extended_price: extendedPrice,
              unit: canon.unit,
              item_code: canon.item_code,
              tax_amount: canon.tax_amount,
              sort_order: existingItems.length + idx + 1,
            };
          });
        if (missingRows.length > 0) {
          await this.lineItemRepo.bulkUpsert(invoice.id, missingRows);
        }
      }

      // Re-read so the update pass sees newly-inserted rows too.
      const allItems =
        existingItems.length < ctx.lineItems.length
          ? await this.lineItemRepo.getByInvoiceId(invoice.id)
          : existingItems;

      await Promise.all(
        result.line_items
          .slice(0, allItems.length)
          .map((normItem, idx) =>
            this.lineItemRepo.updateNormalization(
              allItems[idx]!.id,
              normItem.normalized_payload,
              normItem.unresolved_labels,
              normItem.excluded_labels,
              normItem.matched_mapping_ids,
              "completed",
              normItem.category?.default_account ?? null,
              normItem.category?.default_sub_account ?? null,
            ),
          ),
      );

      invoice.normalized_document = result.normalized_document;
      invoice.normalization_status = "completed";
      normalizationCompleted = true;

      // --- Recommendations build (folded validate.ts): soft failure.
      // If this throws, we keep the successfully-written normalized_document
      // and just skip the recommendations write. Fixes the "catch wipes good
      // data" bug we flagged during Phase 0b review.
      try {
        const recommendations = buildRecommendations(
          result.normalized_document,
          existingItems,
        );
        await this.invoiceRepo.updateMetadata(invoice.id, { recommendations });
        (invoice.metadata as Record<string, unknown>).recommendations =
          recommendations;
      } catch (recErr) {
        console.error(
          `Recommendations generation failed for invoice ${invoice.id} — normalization is still completed; continuing pipeline`,
          recErr,
        );
      }

      // Phase 3: no writes to org_term_recommendations anymore. Unbound labels
      // surface via the Configure Fields panel (Phase 6).
    } catch (err) {
      const errType =
        err instanceof Error ? err.constructor.name : typeof err;
      const errMsg = err instanceof Error ? err.message : String(err);
      const errStack = err instanceof Error ? err.stack : undefined;
      console.error(
        `Normalization failed for invoice ${invoice.id} -- continuing pipeline. type=${errType} message=${errMsg}`,
        errStack,
      );
      if (!normalizationCompleted) {
        // Preserve the canonical extraction as a salvage value so the review
        // UI's `normalized_document.details` lookup still finds vendor_name /
        // invoice_number / etc. Writing `{}` here destroys the only copy of
        // the canonical data (it lives only in step context, not in
        // raw_extraction which holds literal PDF labels).
        const fallbackDocument: Record<string, unknown> = {
          details: ctx.canonicalExtraction.details,
          line_items: ctx.lineItems,
        };
        await this.invoiceRepo.storeNormalizationResults(
          invoice.id,
          fallbackDocument,
          "failed",
        );
        invoice.normalized_document = fallbackDocument;
        invoice.normalization_status = "failed";
      }
    }

    return invoice;
  }

  private async loadOrgConfig(orgId: string): Promise<OrgConfig> {
    const [fields, mappings, categories, rules, settingsRows] = await Promise.all([
      this.fieldRepo.listActive(orgId),
      this.mappingRepo.listActive(orgId),
      this.categoryRepo.listActive(orgId),
      this.ruleRepo.listActive(orgId),
      this.settingsRepo.listOrgDefaults(orgId),
    ]);

    const orgSettings: Record<string, string> = {};
    for (const r of settingsRows) orgSettings[r.setting_key] = r.value;

    return {
      fields,
      mappings,
      categories,
      category_rules: rules,
      org_settings: orgSettings,
      vendor_settings: {},
    };
  }

  private async loadSystemConfig(): Promise<SystemConfig | null> {
    if (!this.sysFieldRepo) return null;

    const now = performance.now();
    if (
      this.systemConfigCache &&
      now - this.systemConfigLoadedAt < SYSTEM_CONFIG_CACHE_TTL
    ) {
      return this.systemConfigCache;
    }

    const [fields, mappings, categories, rules] = await Promise.all([
      this.sysFieldRepo.listActive(),
      this.sysMappingRepo?.listActive() ?? Promise.resolve([]),
      this.sysCategoryRepo?.listActive() ?? Promise.resolve([]),
      this.sysRuleRepo?.listActive() ?? Promise.resolve([]),
    ]);

    const systemSettings: Record<string, string> = {};
    if (this.sysSettingsRepo) {
      const rows = await this.sysSettingsRepo.listActive();
      for (const r of rows) systemSettings[r.setting_key] = r.value;
    }

    const config: SystemConfig = {
      fields,
      mappings,
      categories,
      category_rules: rules,
      system_settings: systemSettings,
    };
    this.systemConfigCache = config;
    this.systemConfigLoadedAt = now;
    return config;
  }
}

// ---------------------------------------------------------------------------
// Recommendations builder (folds validate.ts)
// ---------------------------------------------------------------------------

interface Recommendation {
  type: string;
  message: string;
  [key: string]: unknown;
}

/**
 * Build user-facing recommendations over the canonical normalized_document +
 * per-line DB rows. Absorbed from validate.ts during Phase 0b; preserves BOTH
 * math invariants (header self-consistency AND line-items-to-total).
 */
function buildRecommendations(
  normalizedDocument: Record<string, unknown>,
  lineItems: LineItem[],
): Recommendation[] {
  const out: Recommendation[] = [];
  const details = (normalizedDocument.details as Record<string, unknown>) ?? {};

  // --- Completeness: soft-required header fields ---
  for (const key of SOFT_REQUIRED_HEADER_FIELDS) {
    const v = details[key];
    if (v == null || String(v).trim() === "") {
      out.push({
        type: "missing_field",
        message: `Missing invoice field: ${key}`,
        field_key: key,
      });
    }
  }

  // --- Completeness: no line items at all ---
  if (lineItems.length === 0) {
    out.push({
      type: "missing_field",
      message: "No line items extracted",
    });
  }

  // --- Completeness: unpriced line items ---
  for (const item of lineItems) {
    if (
      item.description &&
      item.unit_price == null &&
      item.extended_price == null
    ) {
      out.push({
        type: "unpriced_item",
        message: `Line item #${item.sort_order} (${item.description}) has no unit_price or extended_price`,
        sort_order: item.sort_order,
      });
    }
  }

  // --- Math invariant 1: header self-consistency (subtotal + tax ≈ total) ---
  const headerTotal = asNumber(details.total_amount);
  const headerSubtotal = asNumber(details.subtotal_amount);
  const headerTax = asNumber(details.tax_amount);
  if (headerTotal != null && headerSubtotal != null && headerTax != null) {
    const expected = round2(headerSubtotal + headerTax);
    if (Math.abs(expected - headerTotal) > MATH_TOLERANCE) {
      out.push({
        type: "header_math_mismatch",
        message: `Header inconsistency: subtotal ${headerSubtotal.toFixed(2)} + tax ${headerTax.toFixed(2)} = ${expected.toFixed(2)}, but total is ${headerTotal.toFixed(2)}`,
        expected,
        actual: headerTotal,
        difference: round2(headerTotal - expected),
      });
    }
  }

  // --- Math invariant 2: line-items-to-total consistency ---
  if (headerTotal != null && lineItems.length > 0) {
    const priced = lineItems.filter((i) => i.extended_price != null);
    if (priced.length > 0) {
      const lineTotal = priced.reduce(
        (sum, i) => sum + (i.extended_price ?? 0),
        0,
      );
      const lineTax = priced.some((i) => i.tax_amount != null)
        ? priced.reduce((sum, i) => sum + (i.tax_amount ?? 0), 0)
        : asNumber(details.tax_amount) ?? 0;
      const freight = asNumber(details.freight_amount) ?? 0;
      const shipping = asNumber(details.shipping_amount) ?? 0;
      const discount = asNumber(details.discount_amount) ?? 0;

      const computed = round2(
        lineTotal + lineTax + freight + shipping - discount,
      );
      if (Math.abs(headerTotal - computed) > MATH_TOLERANCE) {
        const parts = [`Line items: ${lineTotal.toFixed(2)}`];
        if (lineTax) parts.push(`Tax: ${lineTax.toFixed(2)}`);
        if (freight) parts.push(`Freight: ${freight.toFixed(2)}`);
        if (shipping) parts.push(`Shipping: ${shipping.toFixed(2)}`);
        if (discount) parts.push(`Discount: ${discount.toFixed(2)}`);
        const breakdown = parts
          .join(" + ")
          .replace("+ Discount", "- Discount");
        out.push({
          type: "total_mismatch",
          message: `Invoice total is ${headerTotal.toFixed(2)} but computed ${breakdown} = ${computed.toFixed(2)} (difference: ${round2(headerTotal - computed).toFixed(2)})`,
          expected_total: headerTotal,
          computed_total: computed,
          difference: round2(headerTotal - computed),
        });
      }
    }
  }

  return out;
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = parseFloat(v.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
