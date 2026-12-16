import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import realtimePlatformConfig, {
  type RealtimePlatformSettings,
} from '../../realtime/realtime-platform.config.js';
import {
  resolveRealtimeRequestIp,
  type RealtimeRequestPeer,
} from '../../realtime/transport/realtime-request-ip.js';
import chatRealtimeConfig from './chat-realtime.config.js';
import { tooManyRequestsError } from '../../platform/http/api-error.js';

export type ChatRealtimeRateLimitScope =
  | 'chat:message:user'
  | 'chat:message:pair'
  | 'chat:message:burst'
  | 'chat:ticket:user'
  | 'chat:ticket:ip'
  | 'chat:ws:subscribe:socket'
  | 'chat:ws:subscribe:failure';

export type ChatRealtimeRateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
  scope: ChatRealtimeRateLimitScope;
};

type RateLimitSpec = {
  key: string;
  limit: number;
  scope: ChatRealtimeRateLimitScope;
  windowMs: number;
};

type Bucket = {
  count: number;
  windowStartMs: number;
};

const DEFAULT_RETRY_AFTER_SECONDS = 1;

@Injectable()
export class ChatRealtimeRateLimiterService {
  private readonly buckets = new Map<string, Bucket>();
  private clock = () => Date.now();

  constructor(
    @Inject(chatRealtimeConfig.KEY)
    private readonly settings: ConfigType<typeof chatRealtimeConfig>,
    @Inject(realtimePlatformConfig.KEY)
    private readonly platform: Pick<RealtimePlatformSettings, 'proxyProfile'>,
  ) {}

  setClockForTest(clock: () => number) {
    this.clock = clock;
  }

  resetForTest() {
    this.buckets.clear();
    this.clock = () => Date.now();
  }

  consumeMessageSend(input: { targetUserId: string; userId: string }) {
    const pairKey = [input.userId, input.targetUserId].sort().join(':');
    return this.consumeAll([
      {
        key: `message:user:${input.userId}`,
        limit: this.settings.messageUserLimit,
        windowMs: this.settings.messageUserWindowMs,
        scope: 'chat:message:user',
      },
      {
        key: `message:pair:${pairKey}`,
        limit: this.settings.messagePairLimit,
        windowMs: this.settings.messagePairWindowMs,
        scope: 'chat:message:pair',
      },
      {
        key: `message:burst:${input.userId}`,
        limit: this.settings.messageBurstLimit,
        windowMs: this.settings.messageBurstWindowMs,
        scope: 'chat:message:burst',
      },
    ]);
  }

  consumeRealtimeTicket(input: { ip: string; userId: string }) {
    return this.consumeAll([
      {
        key: `ticket:user:${input.userId}`,
        limit: this.settings.ticketUserLimit,
        windowMs: this.settings.ticketUserWindowMs,
        scope: 'chat:ticket:user',
      },
      {
        key: `ticket:ip:${input.ip}`,
        limit: this.settings.ticketIpLimit,
        windowMs: this.settings.ticketIpWindowMs,
        scope: 'chat:ticket:ip',
      },
    ]);
  }

  /** Ticket route IP: the platform resolver with the platform proxy profile. */
  resolveRequestIp(source: RealtimeRequestPeer | undefined): string {
    return resolveRealtimeRequestIp(source, this.platform.proxyProfile);
  }

  consumeThreadSubscription(input: { failed?: boolean; socketId: string }) {
    const specs: RateLimitSpec[] = [
      {
        key: `ws:subscribe:socket:${input.socketId}`,
        limit: this.settings.wsSubscribeSocketLimit,
        windowMs: this.settings.wsSubscribeSocketWindowMs,
        scope: 'chat:ws:subscribe:socket',
      },
    ];

    if (input.failed) {
      specs.push({
        key: `ws:subscribe:failure:${input.socketId}`,
        limit: this.settings.wsSubscribeFailureLimit,
        windowMs: this.settings.wsSubscribeFailureWindowMs,
        scope: 'chat:ws:subscribe:failure',
      });
    }

    return this.consumeAll(specs);
  }

  private consumeAll(specs: RateLimitSpec[]): ChatRealtimeRateLimitResult {
    const nowMs = this.clock();
    const snapshots = specs.map((spec) => ({ spec, bucket: this.resolveBucket(spec, nowMs) }));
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
      this.buckets.set(spec.key, {
        windowStartMs: bucket.windowStartMs,
        count: bucket.count + 1,
      });
    }

    return {
      allowed: true,
      retryAfterSeconds: 0,
      scope: specs[0]?.scope ?? 'chat:message:user',
    };
  }

  private resolveBucket(spec: RateLimitSpec, nowMs: number): Bucket {
    const current = this.buckets.get(spec.key);
    if (!current || nowMs - current.windowStartMs >= spec.windowMs) {
      return {
        windowStartMs: nowMs,
        count: 0,
      };
    }

    return current;
  }
}

export function throwChatRealtimeRateLimitError(result: ChatRealtimeRateLimitResult): never {
  throw tooManyRequestsError(
    'CHAT_REALTIME_RATE_LIMITED',
    '채팅 요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
    {
      retryAfterSeconds: result.retryAfterSeconds,
      scope: result.scope,
    },
  );
}
