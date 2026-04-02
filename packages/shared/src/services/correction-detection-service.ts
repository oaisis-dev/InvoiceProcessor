import type { OrgRecommendationService } from "./org-recommendation-service.js";

export interface DetectedCorrection {
  correction_type: string;
  details: Record<string, unknown>;
}

export class CorrectionDetectionService {
  constructor(
    private readonly recSvc: OrgRecommendationService,
  ) {}

  async detectAndSave(
    orgId: string,
    invoiceId: string,
    vendorName: string | null,
    original: Record<string, unknown>,
    corrected: Record<string, unknown>,
  ): Promise<DetectedCorrection[]> {
    const corrections: DetectedCorrection[] = [];

    // Detect category corrections on line items
    const origItems = (original.line_items as Record<string, unknown>[]) ?? [];
    const corrItems = (corrected.line_items as Record<string, unknown>[]) ?? [];
    const len = Math.min(origItems.length, corrItems.length);
    for (let i = 0; i < len; i++) {
      const origItem = origItems[i]!;
      const corrItem = corrItems[i]!;
      const oldCat = origItem.category as string | undefined;
      const newCat = corrItem.category as string | undefined;
      if (oldCat && newCat && oldCat !== newCat) {
        const desc = (corrItem.description as string) ?? "";
        await this.recSvc.createCategoryRecommendation(orgId, {
          raw_description: desc,
          vendor_name: vendorName,
          suggested_category_code: newCat,
          sample_invoice_id: invoiceId,
          source: "reviewer_correction",
          context: { old_category: oldCat, new_category: newCat },
        });
        corrections.push({
          correction_type: "category",
          details: { description: desc, old: oldCat, new: newCat },
        });
      }
    }

    // Detect field mapping corrections
    const origMappings = (original.field_corrections as Record<string, unknown>[]) ?? [];
    const corrMappings = (corrected.field_corrections as Record<string, unknown>[]) ?? [];
    for (const mapping of corrMappings) {
      if (!origMappings.some((m) => JSON.stringify(m) === JSON.stringify(mapping))) {
        await this.recSvc.createTermRecommendation(orgId, {
          raw_label: (mapping.raw_label as string) ?? "",
          section_type: (mapping.section_type as string) ?? "line_item",
          vendor_name: vendorName,
          suggested_field_key: mapping.new_field_key,
          sample_invoice_id: invoiceId,
          source: "reviewer_correction",
          recommendation_type: "field_mapping",
          context: {
            old_field_key: mapping.old_field_key,
            new_field_key: mapping.new_field_key,
          },
        });
        corrections.push({
          correction_type: "field_mapping",
          details: mapping,
        });
      }
    }

    // Detect value corrections that imply setting hints
    const valueHints = (corrected.value_corrections as Record<string, unknown>[]) ?? [];
    for (const hint of valueHints) {
      await this.recSvc.createTermRecommendation(orgId, {
        raw_label: (hint.field_key as string) ?? "",
        section_type: (hint.section_type as string) ?? "header",
        vendor_name: vendorName,
        suggested_field_key: hint.field_key,
        sample_invoice_id: invoiceId,
        source: "reviewer_correction",
        recommendation_type: "setting_hint",
        context: {
          old_value: hint.old_value,
          new_value: hint.new_value,
          inferred_setting: hint.inferred_setting,
        },
      });
      corrections.push({
        correction_type: "setting_hint",
        details: hint,
      });
    }

    return corrections;
  }
}
