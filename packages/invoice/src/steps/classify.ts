/**
 * ClassifyStep -- classification of line items.
 *
 * Stub that calls OcrServicePort.classifyLineItems().
 */

import type {
  InvoiceRecord,
  LineItemRepository,
} from "@invoiceprocessor/shared";

import type { PipelineStep } from "../pipeline/step.js";
import type { OcrServicePort } from "../ports/ocr-service.js";

export class ClassifyStep implements PipelineStep {
  readonly stageName = "classification";
  readonly progressWeight = 25;

  constructor(
    private readonly ocrService: OcrServicePort,
    private readonly lineItemRepo: LineItemRepository,
  ) {}

  async shouldRun(invoice: InvoiceRecord): Promise<boolean> {
    if (invoice.is_non_invoice) return false;
    return !(await this.lineItemRepo.hasClassifiedItems(invoice.id));
  }

  async execute(invoice: InvoiceRecord): Promise<InvoiceRecord> {
    const items = await this.lineItemRepo.getByInvoiceId(invoice.id);
    if (items.length === 0) return invoice;

    // Prepare items for classification
    const itemsForClassification = items.map((item) => ({
      itemCode: item.item_code ?? `ITEM-${item.sort_order}`,
      description: item.description ?? "",
    }));

    // Classify via OCR service
    const results = await this.ocrService.classifyLineItems(
      itemsForClassification,
    );

    // Build a lookup map from classification results
    const categoryMap = new Map(
      results.map((r) => [r.itemCode, r.category]),
    );

    // Apply classification and persist
    const classifiedItems: Record<string, unknown>[] = items.map((item) => {
      const code = item.item_code ?? `ITEM-${item.sort_order}`;
      const category = categoryMap.get(code) ?? "COS-OTHER";
      return {
        sort_order: item.sort_order,
        quantity: item.quantity,
        size: item.size,
        unit: item.unit,
        description: item.description,
        item_code: item.item_code,
        unit_price: item.unit_price,
        extended_price: item.extended_price,
        tax_amount: item.tax_amount,
        category,
      };
    });

    await this.lineItemRepo.bulkUpsert(invoice.id, classifiedItems);

    return invoice;
  }
}
