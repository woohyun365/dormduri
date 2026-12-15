import { z } from 'zod';

/**
 * Session end signal (node RT D-RT6): a transaction that revokes or expires sessions, suspends or deletes an account,
 * or marks a session as owing reconsent sends `pg_notify(ACCOUNT_SESSION_END_CHANNEL, payload)` inside that same
 * transaction, so a rollback sends nothing. Every API instance listens and re-checks the open realtime connections of
 * those users. The payload names users only; the receiver decides the reason itself. Writers in the user API and the
 * backoffice send the same signal.
 */
export const ACCOUNT_SESSION_END_CHANNEL = 'account_session_end' as const;

/**
 * At most this many users per notification, keeping the payload far under PostgreSQL's 8000-byte NOTIFY limit. A
 * write that ends more users sends several notifications in the same transaction.
 */
export const ACCOUNT_SESSION_END_MAX_USER_IDS = 100;

const sessionEndUserIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/**
 * Strict object: the listening connection is shared with the Socket.IO Postgres adapter, which ignores JSON payloads
 * without its `nsp` and `attachmentId` keys, so this payload never carries them.
 */
export const accountSessionEndSignalPayloadSchema = z.strictObject({
  userIds: z
    .array(sessionEndUserIdSchema)
    .min(1)
    .max(ACCOUNT_SESSION_END_MAX_USER_IDS)
    .refine((userIds) => new Set(userIds).size === userIds.length, 'userIds are unique'),
});

export type AccountSessionEndSignalPayload = z.infer<typeof accountSessionEndSignalPayloadSchema>;
