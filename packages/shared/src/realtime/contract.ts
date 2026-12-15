import { z } from 'zod';
import { isoDateTimeStringSchema } from '../date/primitives.js';

/**
 * Realtime platform contracts read by the API, the Web BFF and browser clients.
 * The platform serves Socket.IO over websocket only at the same-origin `/socket.io/` path; a client takes a
 * single-use ticket first and presents it in the handshake.
 */

/** A connection ticket: 32 random bytes in base64url, usable once within its lifetime. */
export const realtimeTicketSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** The API ticket route response (`POST /api/realtime/tickets`). */
export const realtimeTicketResponseSchema = z.strictObject({
  ticket: realtimeTicketSchema,
  expiresAt: isoDateTimeStringSchema,
});

/**
 * The Web BFF ticket route response: the API ticket and the origin the browser opens the socket on. The origin is
 * exactly what the URL parser gives back as its origin (no path, query, hash, credentials or default port); the
 * client adds the namespace and the default `/socket.io/` path.
 */
export const realtimeBrowserTicketResponseSchema = z.strictObject({
  ticket: realtimeTicketSchema,
  expiresAt: isoDateTimeStringSchema,
  socketOrigin: z.url({ protocol: /^https?$/ }).refine((value) => {
    try {
      return new URL(value).origin === value;
    } catch {
      return false;
    }
  }, 'socketOrigin is exactly an origin'),
});

/** The Socket.IO handshake `auth` object a client sends. */
export const realtimeHandshakeAuthSchema = z.strictObject({
  ticket: realtimeTicketSchema,
});

/** Sent once before the server closes a connection it refused while authenticating it. */
export const REALTIME_ERROR_EVENT = 'realtime.error' as const;

export const realtimeErrorCodeSchema = z.enum([
  'REALTIME_UNAUTHENTICATED',
  'REALTIME_RATE_LIMITED',
]);

/**
 * `REALTIME_UNAUTHENTICATED`: the ticket was missing, unknown, used or expired; take a new ticket and connect again.
 * `REALTIME_RATE_LIMITED`: wait `retryAfterSeconds` before connecting again.
 */
export const realtimeErrorEventSchema = z.discriminatedUnion('code', [
  z.strictObject({
    code: z.literal(realtimeErrorCodeSchema.enum.REALTIME_UNAUTHENTICATED),
  }),
  z.strictObject({
    code: z.literal(realtimeErrorCodeSchema.enum.REALTIME_RATE_LIMITED),
    retryAfterSeconds: z.int().min(1),
  }),
]);

/** Sent once before the server closes an open connection because its session may no longer use it. */
export const REALTIME_DISCONNECT_EVENT = 'realtime.disconnect' as const;

/**
 * `SESSION_ENDED`: the session the connection was opened with was revoked or expired, or the account was deleted.
 * The browser may already hold a newer session (a password change on this device revokes every session and issues a
 * new one), so the client takes one new ticket and reconnects; when the ticket route refuses, it follows that refusal
 * (sign in again, reconsent or restricted screen) and does not retry.
 * `RECONSENT_REQUIRED`: the member owes reconsent; send them to the reconsent screen without reconnecting.
 * `ACCOUNT_RESTRICTED`: the account is suspended or banned; do not reconnect.
 */
export const realtimeDisconnectReasonSchema = z.enum([
  'SESSION_ENDED',
  'RECONSENT_REQUIRED',
  'ACCOUNT_RESTRICTED',
]);

export const realtimeDisconnectEventSchema = z.strictObject({
  reason: realtimeDisconnectReasonSchema,
});

/**
 * Why a browser failed to hold a realtime connection, sent as an anonymous counter (no user identifier) because a
 * blocked websocket never reaches the server. `WEBSOCKET_ERROR`: the transport failed while connecting (a blocked
 * network or a refused handshake look the same to the browser). `CONNECT_TIMEOUT`: the connection did not open in
 * time. `RECONNECT_FAILED`: an open connection dropped and every reconnection attempt failed.
 */
export const realtimeConnectionFailureReasonSchema = z.enum([
  'WEBSOCKET_ERROR',
  'CONNECT_TIMEOUT',
  'RECONNECT_FAILED',
]);

export const realtimeConnectionFailureSignalSchema = z.strictObject({
  reason: realtimeConnectionFailureReasonSchema,
});

export type RealtimeTicket = z.infer<typeof realtimeTicketSchema>;
export type RealtimeTicketResponse = z.infer<typeof realtimeTicketResponseSchema>;
export type RealtimeBrowserTicketResponse = z.infer<typeof realtimeBrowserTicketResponseSchema>;
export type RealtimeHandshakeAuth = z.infer<typeof realtimeHandshakeAuthSchema>;
export type RealtimeErrorCode = z.infer<typeof realtimeErrorCodeSchema>;
export type RealtimeErrorEvent = z.infer<typeof realtimeErrorEventSchema>;
export type RealtimeDisconnectReason = z.infer<typeof realtimeDisconnectReasonSchema>;
export type RealtimeDisconnectEvent = z.infer<typeof realtimeDisconnectEventSchema>;
export type RealtimeConnectionFailureReason = z.infer<typeof realtimeConnectionFailureReasonSchema>;
export type RealtimeConnectionFailureSignal = z.infer<typeof realtimeConnectionFailureSignalSchema>;
