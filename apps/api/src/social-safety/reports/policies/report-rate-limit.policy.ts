/** How many new reports one member sends in a rolling day (incident-enforcement.md). Resends merged into an open report do not count. */
export const REPORT_RATE_LIMIT = 10;
export const REPORT_RATE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * When a member may send the next new report, or null when the next one is within the limit. The window is full while
 * the `REPORT_RATE_LIMIT`-th latest report is still inside it, and frees a place when that report leaves.
 */
export function resolveReportRetryAt(input: {
  latestReceivedAts: readonly Date[];
  now: Date;
}): Date | null {
  const receivedAt = input.latestReceivedAts[REPORT_RATE_LIMIT - 1];
  if (!receivedAt) return null;
  const leavesAt = receivedAt.getTime() + REPORT_RATE_WINDOW_MS;
  return leavesAt > input.now.getTime() ? new Date(leavesAt) : null;
}
