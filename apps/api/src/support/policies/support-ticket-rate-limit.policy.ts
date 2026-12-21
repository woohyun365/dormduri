const HOUR_MS = 60 * 60 * 1000;

/** How many tickets one member writes in a rolling window (support-communication.md SC-R3). Follow-ups do not count. */
export const SUPPORT_TICKET_RATE_WINDOWS = [
  { limit: 5, windowMs: HOUR_MS },
  { limit: 10, windowMs: 24 * HOUR_MS },
] as const;

/** The limits need no more than the latest tickets of the longest window, as many as the highest limit. */
export const SUPPORT_TICKET_RATE_LOOKBACK_MS = Math.max(
  ...SUPPORT_TICKET_RATE_WINDOWS.map((window) => window.windowMs),
);
export const SUPPORT_TICKET_RATE_READ_LIMIT = Math.max(
  ...SUPPORT_TICKET_RATE_WINDOWS.map((window) => window.limit),
);

/**
 * When a member may write the next ticket, or null when the next one is within every limit. A window is full while its
 * `limit`-th latest ticket is still inside it, and frees a place when that ticket leaves; with both windows full the
 * later of the two times counts.
 */
export function resolveSupportTicketRetryAt(input: {
  latestCreatedAts: readonly Date[];
  now: Date;
}): Date | null {
  const freeAt = SUPPORT_TICKET_RATE_WINDOWS.flatMap(({ limit, windowMs }) => {
    const createdAt = input.latestCreatedAts[limit - 1];
    const leavesAt = createdAt ? createdAt.getTime() + windowMs : 0;
    return leavesAt > input.now.getTime() ? [leavesAt] : [];
  });
  return freeAt.length > 0 ? new Date(Math.max(...freeAt)) : null;
}
