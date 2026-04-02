/**
 * ValidateStep -- business-layer validation of extracted invoice data.
 *
 * Translated from backend/worker-invoice-processor/src/pipeline/steps/validate.py
 *
 * Soft-required field checks, unpriced-item detection, and
 * price-shift recommendations.
 */

import type {
  InvoiceRecord,
  InvoiceRepository,
  LineItem,
  LineItemRepository,
} from "@invoiceprocessor/shared";

import type { PipelineStep } from "../pipeline/step.js";
import { parseAmountOrZero } from "../utils/currency.js";

const SOFT_REQUIRED_INVOICE_FIELDS = ["number", "date", "total"];
const SOFT_REQUIRED_VENDOR_FIELDS = ["name"];

export class ValidateStep implements PipelineStep {
  readonly stageName = "validation";
  readonly progressWeight = 7;

  constructor(
    private readonly invoiceRepo: InvoiceRepository,
    private readonly lineItemRepo: LineItemRepository,
  ) {}

  async shouldRun(invoice: InvoiceRecord): Promise<boolean> {
    if (invoice.is_non_invoice) return false;
    return !(invoice.metadata as Record<string, unknown>).validated;
  }

  async execute(invoice: InvoiceRecord): Promise<InvoiceRecord> {
    const warnings: string[] = [];
    const meta = invoice.metadata as Record<string, unknown>;

    const invoiceInfo =
      (meta["Invoice Information"] as Record<string, unknown>) ?? {};
    const vendorInfo =
      (meta["Vendor Information"] as Record<string, unknown>) ?? {};

    // Check invoice header fields
    for (const field of SOFT_REQUIRED_INVOICE_FIELDS) {
      const val = invoiceInfo[field];
      if (val == null || String(val).trim() === "") {
        warnings.push(`Missing invoice field: ${field}`);
      }
    }

    // Check vendor fields
    for (const field of SOFT_REQUIRED_VENDOR_FIELDS) {
      const val = vendorInfo[field];
      if (val == null || String(val).trim() === "") {
        warnings.push(`Missing vendor field: ${field}`);
      }
    }

    // Check line items from DB
    const lineItems = await this.lineItemRepo.getByInvoiceId(invoice.id);
    if (lineItems.length === 0) {
      warnings.push("No line items extracted");
    }

    // Check for unpriced line items
    const unpriced = findUnpricedItems(lineItems);

    const recommendations: Record<string, unknown>[] = [];

    for (const item of unpriced) {
      recommendations.push({
        type: "unpriced_item",
        message:
          `Line item #${item.sort_order} ` +
          `(${item.description}) has no unit_price or extended_price`,
        sort_order: item.sort_order,
      });
    }

    for (const w of warnings) {
      recommendations.push({ type: "missing_field", message: w });
    }

    meta.recommendations = recommendations;
    await this.invoiceRepo.updateMetadata(invoice.id, {
      recommendations,
    });

    meta.validated = true;
    await this.invoiceRepo.updateMetadata(invoice.id, { validated: true });

    return invoice;
  }
}

function findUnpricedItems(lineItems: LineItem[]): LineItem[] {
  return lineItems.filter(
    (item) =>
      item.description &&
      item.unit_price == null &&
      item.extended_price == null,
  );
}

/**
 * Compare invoice total against line items + tax + freight + shipping - discount.
 * Returns a list of recommendation dicts (empty if no mismatch).
 */
export function checkTotalMismatch(
  invoice: InvoiceRecord,
  lineItems: LineItem[],
): Record<string, unknown>[] {
  if (invoice.total_amount == null) return [];
  if (lineItems.length === 0) return [];

  const pricedItems = lineItems.filter((i) => i.extended_price != null);
  if (pricedItems.length === 0) return [];

  const expected = Math.round(invoice.total_amount * 100) / 100;
  const lineTotal = pricedItems.reduce(
    (sum, i) => sum + (i.extended_price ?? 0),
    0,
  );
  const lineTax = pricedItems.reduce(
    (sum, i) => sum + (i.tax_amount ?? 0),
    0,
  );

  const meta = invoice.metadata as Record<string, unknown>;
  const header =
    (meta["Invoice Information"] as Record<string, unknown>) ?? {};
  const hasLineTax = pricedItems.some((i) => i.tax_amount != null);

  const tax = hasLineTax ? lineTax : parseAmountOrZero(header.tax);
  const freight = parseAmountOrZero(header.freight);
  const shipping = parseAmountOrZero(header.shipping);
  const discount = parseAmountOrZero(header.discount);

  const computed =
    Math.round((lineTotal + tax + freight + shipping - discount) * 100) / 100;

  if (Math.abs(expected - computed) <= 0.01) return [];

  const parts: string[] = [`Line items: $${lineTotal.toFixed(2)}`];
  if (tax) parts.push(`Tax: $${tax.toFixed(2)}`);
  if (freight) parts.push(`Freight: $${freight.toFixed(2)}`);
  if (shipping) parts.push(`Shipping: $${shipping.toFixed(2)}`);
  if (discount) parts.push(`Discount: $${discount.toFixed(2)}`);

  const breakdown = parts
    .join(" + ")
    .replace("+ Discount", "- Discount");
  const difference =
    Math.round((expected - computed) * 100) / 100;

  return [
    {
      type: "total_mismatch",
      message:
        `Invoice total is $${expected.toFixed(2)} but computed ` +
        `${breakdown} = $${computed.toFixed(2)} ` +
        `(difference: $${difference.toFixed(2)})`,
      expected_total: expected,
      computed_total: computed,
      difference,
    },
  ];
}
