/** A share of fewer people or visits than this is shown as counts only. */
export const PRODUCT_METRIC_RATE_MIN_BASE = 10;

/**
 * The share to show, from 0 to 1, or null when only the counts are shown: the base is too small, or the part is larger
 * than the base (a browser that refuses cookies can sign up without a counted visit).
 */
export function productMetricRate({ part, base }: { part: number; base: number }): number | null {
  if (base < PRODUCT_METRIC_RATE_MIN_BASE || part > base) return null;
  return part / base;
}
