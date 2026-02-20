/**
 * Determine whether an invoice's total_amount mismatches the sum of its
 * line item extended_prices.  Uses 2-decimal rounding to avoid FP drift.
 */
export function computeHasMismatch(
  totalAmount: number | null | undefined,
  items: { extended_price: number | null }[]
): boolean {
  if (totalAmount == null) return false;
  const prices = items
    .map((i) => i.extended_price)
    .filter((p): p is number => p != null);
  if (prices.length === 0) return false;
  const computed = Math.round(prices.reduce((s, p) => s + p, 0) * 100) / 100;
  const expected = Math.round(totalAmount * 100) / 100;
  return expected !== computed;
}
