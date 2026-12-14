import { z } from 'zod';

/** The client a session signed in from: the Web BFF or an app that calls the API itself. Shown, never trusted. */
export const authClientKindSchema = z.enum(['WEB', 'MOBILE']);

/**
 * Request header that names the client kind on login, signup and password change. A missing or unknown value
 * is `WEB`. The kind is for the device list only and never decides access.
 */
export const AUTH_CLIENT_KIND_HEADER = 'X-Auth-Client-Kind';

/** The device name when the user agent matches no known browser or operating system. */
export const AUTH_UNKNOWN_DEVICE_NAME = '알 수 없는 기기';

/** One active session of the signed-in member, as the device list shows it. */
export const authSessionDeviceSchema = z.strictObject({
  id: z.string(),
  clientKind: authClientKindSchema,
  /** '브라우저 · OS' from a fixed table, or `AUTH_UNKNOWN_DEVICE_NAME`. */
  deviceName: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
  /** Sign-in or the latest session renewal. */
  lastUsedAt: z.iso.datetime({ offset: true }),
  /** The session that made this request. */
  current: z.boolean(),
});

export const authSessionListResponseSchema = z.strictObject({
  sessions: z.array(authSessionDeviceSchema),
});

/** The session id in `DELETE /auth/sessions/:sessionId`. */
export const authSessionIdSchema = z.uuid();
/** Ending another device: the path id is not a session id at all (HTTP 400). */
export const AUTH_SESSION_ID_INVALID_CODE = 'AUTH_SESSION_ID_INVALID' as const;
/** Ending another device: the id is not an active session of this member. */
export const AUTH_SESSION_NOT_FOUND_CODE = 'AUTH_SESSION_NOT_FOUND' as const;
/** Ending another device: the id is the requesting session, which ends by logout instead. */
export const AUTH_SESSION_IS_CURRENT_CODE = 'AUTH_SESSION_IS_CURRENT' as const;

/**
 * `POST /auth/sessions/revoke-others`: every other active session of the member ended at once, the requesting one
 * kept. `revokedCount` is how many ended; zero (no other device) is still a success.
 */
export const authSessionRevokeOthersResponseSchema = z.strictObject({
  success: z.literal(true),
  revokedCount: z.number().int().nonnegative(),
});

export type AuthClientKind = z.infer<typeof authClientKindSchema>;
export type AuthSessionDevice = z.infer<typeof authSessionDeviceSchema>;
export type AuthSessionListResponse = z.infer<typeof authSessionListResponseSchema>;
export type AuthSessionRevokeOthersResponse = z.infer<typeof authSessionRevokeOthersResponseSchema>;
