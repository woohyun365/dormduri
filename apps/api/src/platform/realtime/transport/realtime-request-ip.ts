import { normalizePeerIp } from '../../platform/http/trusted-proxy-peer.js';
import type { RealtimeProxyProfile } from '../realtime-platform.config.js';

export type RealtimeRequestPeer = {
  headers?: Record<string, string | string[] | undefined>;
  peerAddress?: string | null;
};

/** Raw peer first: a forwarded address counts only when the peer is a trusted proxy. */
export function resolveRealtimeRequestIp(
  source: RealtimeRequestPeer | undefined,
  profile?: RealtimeProxyProfile,
): string {
  const peer = normalizePeerIp(source?.peerAddress);
  if (!peer) return 'unknown';
  if (profile?.enabled && profile.isTrustedPeer(peer)) {
    const forwarded = normalizePeerIp(readSingleRealtimeHeader(source?.headers, 'x-forwarded-for'));
    if (forwarded) return forwarded;
  }
  return peer;
}

/** Reject competing spellings and wire-level duplicates (Node joins those with commas). */
export function readSingleRealtimeHeader(
  headers: RealtimeRequestPeer['headers'],
  name: string,
): string | undefined {
  const entries = Object.entries(headers ?? {}).filter(([key]) => key.toLowerCase() === name);
  if (entries.length !== 1) return undefined;
  const value = entries[0]?.[1];
  return typeof value === 'string' && !value.includes(',') ? value.trim() : undefined;
}
