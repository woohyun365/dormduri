import { Inject, Injectable } from '@nestjs/common';
import realtimePlatformConfig, {
  type RealtimePlatformSettings,
} from '../realtime-platform.config.js';
import {
  resolveRealtimeRequestIp,
  type RealtimeRequestPeer,
} from '../transport/realtime-request-ip.js';

export type RealtimeConnectionRateLimitScope =
  | 'realtime:ticket:user'
  | 'realtime:ticket:ip'
  | 'realtime:connect:ip'
  | 'realtime:connect:user'
  | 'realtime:connect:concurrent-user';

type RateLimitSpec = {
  key: string;
  limit: number;
  windowMs: number;
  scope: RealtimeConnectionRateLimitScope;
};

export type RealtimeConnectionRateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
  scope: RealtimeConnectionRateLimitScope;
};

type Bucket = {
  count: number;
  windowStartMs: number;
};

const DEFAULT_RETRY_AFTER_SECONDS = 1;

/**
 * Instance-local ticket and connection rate limits and per-user concurrent socket counts (all namespaces). The ticket
 * route keys its IP limit on the HTTP trust address (`req.ip`); the socket handshake keys on the realtime trust.
 */
@Injectable()
export class RealtimeConnectionLimiterService {
  private readonly buckets = new Map<string, Bucket>();
  private readonly userSocketCounts = new Map<string, number>();
  private clock = () => Date.now();

  constructor(
    @Inject(realtimePlatformConfig.KEY)
    private readonly settings: RealtimePlatformSettings,
  ) {}

  setClockForTest(clock: () => number) {
    this.clock = clock;
  }

  resetForTest() {
    this.buckets.clear();
    this.userSocketCounts.clear();
    this.clock = () => Date.now();
  }

  resolveRequestIp(source: RealtimeRequestPeer | undefined): string {
    return resolveRealtimeRequestIp(source, this.settings.proxyProfile);
  }

  /** Both ticket limits pass or neither counts: a refused request does not spend the other budget. */
  consumeTicket(input: { userId: string; ip: string }): RealtimeConnectionRateLimitResult {
    return this.consumeAll([
      {
        key: `ticket:user:${input.userId}`,
        limit: this.settings.ticketUserLimit,
        windowMs: this.settings.ticketUserWindowMs,
        scope: 'realtime:ticket:user',
      },
      {
        key: `ticket:ip:${input.ip}`,
        limit: this.settings.ticketIpLimit,
        windowMs: this.settings.ticketIpWindowMs,
        scope: 'realtime:ticket:ip',
      },
    ]);
  }

  consumeConnectIp(input: { ip: string }): RealtimeConnectionRateLimitResult {
    return this.consume({
      key: `connect:ip:${input.ip}`,
      limit: this.settings.wsConnectIpLimit,
      windowMs: this.settings.wsConnectIpWindowMs,
      scope: 'realtime:connect:ip',
    });
  }

  consumeConnectUser(input: { userId: string }): RealtimeConnectionRateLimitResult {
    return this.consume({
      key: `connect:user:${input.userId}`,
      limit: this.settings.wsConnectUserLimit,
      windowMs: this.settings.wsConnectUserWindowMs,
      scope: 'realtime:connect:user',
    });
  }

  tryRegisterUserSocket(input: { userId: string }): RealtimeConnectionRateLimitResult {
    const currentCount = this.userSocketCounts.get(input.userId) ?? 0;
    if (currentCount >= this.settings.wsConcurrentUserLimit) {
      return {
        allowed: false,
        retryAfterSeconds: DEFAULT_RETRY_AFTER_SECONDS,
        scope: 'realtime:connect:concurrent-user',
      };
    }

    this.userSocketCounts.set(input.userId, currentCount + 1);
    return {
      allowed: true,
      retryAfterSeconds: 0,
      scope: 'realtime:connect:concurrent-user',
    };
  }

  unregisterUserSocket(input: { userId: string }) {
    const currentCount = this.userSocketCounts.get(input.userId) ?? 0;
    if (currentCount <= 1) {
      this.userSocketCounts.delete(input.userId);
      return;
    }

    this.userSocketCounts.set(input.userId, currentCount - 1);
  }

  getUserSocketCountForTest(userId: string) {
    return this.userSocketCounts.get(userId) ?? 0;
  }

  private consume(spec: RateLimitSpec): RealtimeConnectionRateLimitResult {
    return this.consumeAll([spec]);
  }

  private consumeAll(
    specs: readonly [RateLimitSpec, ...RateLimitSpec[]],
  ): RealtimeConnectionRateLimitResult {
    const nowMs = this.clock();
    const snapshots = specs.map((spec) => {
      const current = this.buckets.get(spec.key);
      const bucket =
        !current || nowMs - current.windowStartMs >= spec.windowMs
          ? { windowStartMs: nowMs, count: 0 }
          : current;
      return { spec, bucket };
    });

    const denied = snapshots.find(({ spec, bucket }) => bucket.count >= spec.limit);
    if (denied) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          DEFAULT_RETRY_AFTER_SECONDS,
          Math.ceil((denied.bucket.windowStartMs + denied.spec.windowMs - nowMs) / 1_000),
        ),
        scope: denied.spec.scope,
      };
    }

    for (const { spec, bucket } of snapshots) {
      this.buckets.set(spec.key, { windowStartMs: bucket.windowStartMs, count: bucket.count + 1 });
    }
    return { allowed: true, retryAfterSeconds: 0, scope: specs[0].scope };
  }
}
