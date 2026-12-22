import { createHash } from 'node:crypto';

/** The channel name before the schema is added; the dispatchers listen on the name of their own schema. */
export const NOTIFICATION_OUTBOX_CHANNEL_BASE = 'notification_outbox';

/**
 * The only value the signal carries: it says that rows are waiting, and the dispatcher reads them from the table. It
 * holds no notification content and no recipient (docs/policies/notification-inbox.md NI-R6).
 */
export const NOTIFICATION_OUTBOX_SIGNAL = 'wake';

/**
 * The channel the dispatchers of a database schema listen on. Channels are shared by the whole database, so a schema
 * other than `public` adds a digest of its name. The user API names its LISTEN channels by the same rule and a test there
 * compares the two; the backoffice API, which only signals, takes the name from here.
 */
export function notificationOutboxChannel(schema: string | null | undefined): string {
  if (!schema || schema === 'public') return NOTIFICATION_OUTBOX_CHANNEL_BASE;
  const digest = createHash('sha256').update(schema).digest('hex').slice(0, 12);
  return `${NOTIFICATION_OUTBOX_CHANNEL_BASE}@${digest}`;
}
