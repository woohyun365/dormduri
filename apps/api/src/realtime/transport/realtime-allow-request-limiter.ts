import type { IncomingMessage } from 'node:http';
import type { RealtimePlatformSettings } from '../realtime-platform.config.js';
import { resolveRealtimeRequestIp } from './realtime-request-ip.js';

type Bucket = {
  count: number;
  windowStartMs: number;
};

/** Pre-auth IP budget for the Engine.IO handshake (before a namespace or ticket exists). */
export function createRealtimeAllowRequestIpRateLimiter(
  settings: Pick<
    RealtimePlatformSettings,
    'proxyProfile' | 'wsConnectIpLimit' | 'wsConnectIpWindowMs'
  >,
  clock: () => number = () => Date.now(),
) {
  const buckets = new Map<string, Bucket>();

  return (request: IncomingMessage) => {
    const nowMs = clock();
    const ip = resolveRealtimeRequestIp(
      {
        headers: request.headers,
        peerAddress: request.socket.remoteAddress,
      },
      settings.proxyProfile,
    );
    const current = buckets.get(ip);
    const bucket =
      !current || nowMs - current.windowStartMs >= settings.wsConnectIpWindowMs
        ? { count: 0, windowStartMs: nowMs }
        : current;

    if (bucket.count >= settings.wsConnectIpLimit) {
      return false;
    }

    buckets.set(ip, {
      count: bucket.count + 1,
      windowStartMs: bucket.windowStartMs,
    });
    return true;
  };
}
