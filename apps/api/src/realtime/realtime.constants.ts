/** Event a namespace emits before it closes a socket whose connection was rejected. */
export const REALTIME_ERROR_EVENT_NAME = 'realtime.error';
export const REALTIME_UNAUTHENTICATED_CODE = 'REALTIME_UNAUTHENTICATED';
export const REALTIME_RATE_LIMITED_CODE = 'REALTIME_RATE_LIMITED';

/** The handshake runs before any namespace is chosen, so its rejections carry this namespace label. */
export const REALTIME_HANDSHAKE_NAMESPACE_LABEL = 'none';

export function realtimeUserRoom(userId: string) {
  return `user:${userId}`;
}
