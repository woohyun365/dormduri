/** The channel name the user API turns into a schema-specific name before it listens and signals. */
export const NOTIFICATION_OUTBOX_CHANNEL_BASE = 'notification_outbox';

/**
 * The only value the signal carries: it says that rows are waiting, and the dispatcher reads them from the table. It
 * holds no notification content and no recipient (docs/policies/notification-inbox.md NI-R6).
 */
export const NOTIFICATION_OUTBOX_SIGNAL = 'wake';
