/** The handshake runs before any namespace is chosen, so its rejections carry this namespace label. */
export const REALTIME_HANDSHAKE_NAMESPACE_LABEL = 'none';

export function realtimeUserRoom(userId: string) {
  return `user:${userId}`;
}
