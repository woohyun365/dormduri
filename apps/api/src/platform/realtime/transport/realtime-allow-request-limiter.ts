import type { IncomingMessage } from 'node:http';
import type { RealtimePlatformSettings } from '../realtime-platform.config.js';
import { FixedWindowBuckets } from '../connection/fixed-window-buckets.js';
import { resolveRealtimeRequestIp } from './realtime-request-ip.js';

/** Pre-auth IP budget for the Engine.IO handshake (before a namespace or ticket exists). */
export function createRealtimeAllowRequestIpRateLimiter(
  settings: Pick<
    RealtimePlatformSettings,
    'proxyProfile' | 'wsConnectIpLimit' | 'wsConnectIpWindowMs'
  >,
  clock: () => number = () => Date.now(),
) {
  const buckets = new FixedWindowBuckets();

  return (request: IncomingMessage) => {
    const nowMs = clock();
    const ip = resolveRealtimeRequestIp(
      {
        headers: request.headers,
        peerAddress: request.socket.remoteAddress,
      },
      settings.proxyProfile,
    );
    const bucket = buckets.read(ip, settings.wsConnectIpWindowMs, nowMs);

    if (bucket.count >= settings.wsConnectIpLimit) {
      return false;
    }

    buckets.add(ip, settings.wsConnectIpWindowMs, bucket);
    return true;
  };
}
