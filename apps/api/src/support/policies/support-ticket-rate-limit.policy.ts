const HOUR_MS = 60 * 60 * 1000;

type RateWindows = readonly { readonly limit: number; readonly windowMs: number }[];

/** How many tickets one member writes in a rolling window (support-communication.md SC-R3). Replies have their own limit. */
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

/** How many replies one member writes in a rolling window, over all their tickets (SC-R3). */
export const SUPPORT_REPLY_RATE_WINDOWS = [
  { limit: 20, windowMs: HOUR_MS },
  { limit: 50, windowMs: 24 * HOUR_MS },
] as const;
export const SUPPORT_REPLY_RATE_LOOKBACK_MS = Math.max(
  ...SUPPORT_REPLY_RATE_WINDOWS.map((window) => window.windowMs),
);
export const SUPPORT_REPLY_RATE_READ_LIMIT = Math.max(
  ...SUPPORT_REPLY_RATE_WINDOWS.map((window) => window.limit),
);

type RecentWrites = { latestCreatedAts: readonly Date[]; now: Date };

export function resolveSupportTicketRetryAt(input: RecentWrites): Date | null {
  return resolveRetryAt(SUPPORT_TICKET_RATE_WINDOWS, input);
}

export function resolveSupportReplyRetryAt(input: RecentWrites): Date | null {
  return resolveRetryAt(SUPPORT_REPLY_RATE_WINDOWS, input);
}

/**
 * When a member may write the next one, or null when it is within every limit. A window is full while its `limit`-th
 * latest one is still inside it, and frees a place when that one leaves; with both windows full the later of the two
 * times counts.
 */
function resolveRetryAt(windows: RateWindows, input: RecentWrites): Date | null {
  const freeAt = windows.flatMap(({ limit, windowMs }) => {
    const createdAt = input.latestCreatedAts[limit - 1];
    const leavesAt = createdAt ? createdAt.getTime() + windowMs : 0;
    return leavesAt > input.now.getTime() ? [leavesAt] : [];
  });
  return freeAt.length > 0 ? new Date(Math.max(...freeAt)) : null;
}
