/**
 * Determine whether an invoice's total_amount mismatches the sum of its
 * line item extended_prices + tax_amounts.  Uses 2-decimal rounding to
 * avoid FP drift.
 */
export function computeHasMismatch(
  totalAmount: number | null | undefined,
  items: { extended_price: number | null; tax_amount?: number | null }[]
): boolean {
  if (totalAmount == null) return false;
  const pricedItems = items.filter((i) => i.extended_price != null);
  if (pricedItems.length === 0) return false;
  const sum = pricedItems.reduce(
    (s, i) => s + (i.extended_price ?? 0) + (i.tax_amount ?? 0),
    0
  );
  const computed = Math.round(sum * 100) / 100;
  const expected = Math.round(totalAmount * 100) / 100;
  return expected !== computed;
}
