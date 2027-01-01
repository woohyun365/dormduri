/**
 * How long a job waits after its `attempts`th try failed: `baseMs` after the first, twice as long after each next one,
 * never more than `maxMs`. `maxDoublings` ends the growth earlier, for a job whose `maxMs` is a setting.
 */
export function retryDelayMs(
  attempts: number,
  limits: { baseMs: number; maxMs: number; maxDoublings?: number },
): number {
  const doublings = Math.max(0, Math.min(attempts - 1, limits.maxDoublings ?? Infinity));
  return Math.min(limits.maxMs, limits.baseMs * 2 ** doublings);
}
