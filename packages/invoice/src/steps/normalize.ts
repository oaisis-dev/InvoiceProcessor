/**
 * NormalizeStep -- deterministic normalization of extracted invoice data.
 *
 * Translated from backend/worker-invoice-processor/src/pipeline/steps/normalize.py
 *
 * Reads raw_extraction and org config, runs NormalizationEngine, persists
 * normalized_document + promoted columns + line item normalization data.
 * Non-blocking: if normalization fails, invoice still reaches ready_for_review.
 */

import type {
  InvoiceRecord,
  InvoiceRepository,
  LineItemRepository,
  NormalizationEngine,
  NormalizationResult,
  OrgCanonicalFieldRepository,
  OrgCategoryRepository,
  OrgCategoryRuleRepository,
  OrgConfig,
  OrgNormalizationSettingsRepository,
  OrgRecommendationService,
  OrgTermMappingRepository,
  SystemCanonicalFieldRepository,
  SystemCategoryRepository,
  SystemCategoryRuleRepository,
  SystemConfig,
  SystemNormalizationSettingsRepository,
  SystemTermMappingRepository,
} from "@invoiceprocessor/shared";

import type { PipelineStep } from "../pipeline/step.js";

/** System config TTL in milliseconds (5 minutes). */
const SYSTEM_CONFIG_CACHE_TTL = 300_000;

export interface NormalizeStepDeps {
  invoiceRepo: InvoiceRepository;
  lineItemRepo: LineItemRepository;
  fieldRepo: OrgCanonicalFieldRepository;
  mappingRepo: OrgTermMappingRepository;
  categoryRepo: OrgCategoryRepository;
  ruleRepo: OrgCategoryRuleRepository;
  settingsRepo: OrgNormalizationSettingsRepository;
  recommendationService?: OrgRecommendationService | null;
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
  private readonly recommendationSvc: OrgRecommendationService | null;
  private readonly sysFieldRepo: SystemCanonicalFieldRepository | null;
  private readonly sysMappingRepo: SystemTermMappingRepository | null;
  private readonly sysCategoryRepo: SystemCategoryRepository | null;
  private readonly sysRuleRepo: SystemCategoryRuleRepository | null;
  private readonly sysSettingsRepo: SystemNormalizationSettingsRepository | null;
  private readonly engine: NormalizationEngine;

  private systemConfigCache: SystemConfig | null = null;
  private systemConfigLoadedAt = 0;

  constructor(deps: NormalizeStepDeps, engine: NormalizationEngine) {
    this.invoiceRepo = deps.invoiceRepo;
    this.lineItemRepo = deps.lineItemRepo;
    this.fieldRepo = deps.fieldRepo;
    this.mappingRepo = deps.mappingRepo;
    this.categoryRepo = deps.categoryRepo;
    this.ruleRepo = deps.ruleRepo;
    this.settingsRepo = deps.settingsRepo;
    this.recommendationSvc = deps.recommendationService ?? null;
    this.sysFieldRepo = deps.sysFieldRepo ?? null;
    this.sysMappingRepo = deps.sysMappingRepo ?? null;
    this.sysCategoryRepo = deps.sysCategoryRepo ?? null;
    this.sysRuleRepo = deps.sysRuleRepo ?? null;
    this.sysSettingsRepo = deps.sysSettingsRepo ?? null;
    this.engine = engine;
  }

  async shouldRun(invoice: InvoiceRecord): Promise<boolean> {
    if (!invoice.raw_extraction || Object.keys(invoice.raw_extraction).length === 0) {
      return false;
    }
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
    try {
      const orgConfig = await this.loadOrgConfig(invoice.org_id);
      const systemConfig = await this.loadSystemConfig();
      const configVersion = await this.settingsRepo.getOrgConfigVersion(
        invoice.org_id,
      );

      const result = this.engine.normalize(
        invoice.raw_extraction,
        orgConfig,
        systemConfig,
      );

      // Persist invoice-level normalization results
      await this.invoiceRepo.storeNormalizationResults(
        invoice.id,
        result.normalized_document,
        "completed",
        configVersion,
        result.promoted_columns,
      );

      // Persist per-line-item normalization data (parallel)
      const existingItems = await this.lineItemRepo.getByInvoiceId(invoice.id);
      const updatePromises = result.line_items
        .slice(0, existingItems.length)
        .map((normItem, idx) => {
          const account = normItem.category?.default_account ?? null;
          const subAccount = normItem.category?.default_sub_account ?? null;
          return this.lineItemRepo.updateNormalization(
            existingItems[idx]!.id,
            normItem.normalized_payload,
            normItem.unresolved_labels,
            normItem.excluded_labels,
            normItem.matched_mapping_ids,
            "completed",
            account,
            subAccount,
          );
        });
      await Promise.all(updatePromises);

      // Create recommendations for unresolved labels and categories
      await this.createRecommendations(invoice, result);

      // Update in-memory record
      invoice.normalized_document = result.normalized_document;
      invoice.normalization_status = "completed";
    } catch (err) {
      console.error(
        `Normalization failed for invoice ${invoice.id} -- continuing pipeline`,
        err,
      );
      await this.invoiceRepo.storeNormalizationResults(
        invoice.id,
        {},
        "failed",
      );
      invoice.normalization_status = "failed";
    }

    return invoice;
  }

  private async loadOrgConfig(orgId: string): Promise<OrgConfig> {
    const [fields, mappings, categories, rules, settingsRows] =
      await Promise.all([
        this.fieldRepo.listActive(orgId),
        this.mappingRepo.listActive(orgId),
        this.categoryRepo.listActive(orgId),
        this.ruleRepo.listActive(orgId),
        this.settingsRepo.listOrgDefaults(orgId),
      ]);

    const orgSettings: Record<string, string> = {};
    for (const r of settingsRows) {
      orgSettings[r.setting_key] = r.value;
    }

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
      for (const r of rows) {
        systemSettings[r.setting_key] = r.value;
      }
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

  private async createRecommendations(
    invoice: InvoiceRecord,
    result: NormalizationResult,
  ): Promise<void> {
    if (!this.recommendationSvc) return;

    const vendorName = invoice.vendor_name ?? "";

    // Unresolved labels -> term recommendations
    for (const label of result.unresolved_labels) {
      try {
        await this.recommendationSvc.createTermRecommendation(invoice.org_id, {
          raw_label: label,
          section_type: "line_item",
          vendor_name_pattern: vendorName,
          recommendation_type: "field_mapping",
          source: "pipeline",
          sample_invoice_id: invoice.id,
        });
      } catch {
        // Non-blocking
      }
    }

    // Unresolved categories -> category recommendations
    for (const desc of result.unresolved_categories) {
      try {
        await this.recommendationSvc.createCategoryRecommendation(
          invoice.org_id,
          {
            raw_description: desc,
            vendor_name_pattern: vendorName,
            source: "pipeline",
            sample_invoice_id: invoice.id,
          },
        );
      } catch {
        // Non-blocking
      }
    }

    // Parse failures -> term recommendations with type 'parse_failure'
    for (const failure of result.cast_failures) {
      try {
        await this.recommendationSvc.createTermRecommendation(invoice.org_id, {
          raw_label: failure.raw_value?.slice(0, 100) ?? "unknown",
          section_type: "line_item",
          vendor_name_pattern: vendorName,
          recommendation_type: "parse_failure",
          source: "pipeline",
          sample_invoice_id: invoice.id,
          suggested_field_key: failure.error ?? failure.attempted_format,
        });
      } catch {
        // Non-blocking
      }
    }
  }
}
