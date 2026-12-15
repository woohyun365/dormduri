import { describe, expect, it } from 'vitest';
import {
  readRealtimeProxyProfile,
  type RealtimeProxyProfile,
} from '../../realtime/realtime-platform.config.js';
import { ChatRealtimeRateLimiterService } from './chat-realtime-rate-limiter.service.js';

function createSettings(overrides: Record<string, unknown> = {}) {
  return {
    dispatcherEnabled: false,
    dispatcherIntervalMs: 1_000,
    dispatcherBatchSize: 50,
    dispatcherClaimLeaseMs: 30_000,
    dispatcherRetryBaseMs: 1_000,
    dispatcherRetryMaxMs: 60_000,
    messageUserLimit: 2,
    messageUserWindowMs: 60_000,
    messagePairLimit: 2,
    messagePairWindowMs: 60_000,
    messageBurstLimit: 1,
    messageBurstWindowMs: 10_000,
    ticketUserLimit: 1,
    ticketUserWindowMs: 60_000,
    ticketIpLimit: 2,
    ticketIpWindowMs: 60_000,
    wsSubscribeSocketLimit: 2,
    wsSubscribeSocketWindowMs: 60_000,
    wsSubscribeFailureLimit: 1,
    wsSubscribeFailureWindowMs: 60_000,
    ...overrides,
  };
}

function createLimiter(
  overrides: Record<string, unknown> & { proxyProfile?: RealtimeProxyProfile } = {},
) {
  let nowMs = 1_000;
  const { proxyProfile = readRealtimeProxyProfile({}), ...settings } = overrides;
  const limiter = new ChatRealtimeRateLimiterService(createSettings(settings), { proxyProfile });
  limiter.setClockForTest(() => nowMs);

  return {
    limiter,
    advance: (ms: number) => {
      nowMs += ms;
    },
  };
}

describe('ChatRealtimeRateLimiterService', () => {
  it('후순위 IP bucket 거절은 새 user bucket을 소비하지 않고 허용된 요청만 함께 소비한다', () => {
    const { limiter } = createLimiter({ ticketUserLimit: 1, ticketIpLimit: 1 });
    expect(limiter.consumeRealtimeTicket({ userId: 'A', ip: 'X' }).allowed).toBe(true);
    expect(limiter.consumeRealtimeTicket({ userId: 'B', ip: 'X' })).toMatchObject({
      allowed: false,
      scope: 'chat:ticket:ip',
    });
    expect(limiter.consumeRealtimeTicket({ userId: 'B', ip: 'Y' }).allowed).toBe(true);
    expect(limiter.consumeRealtimeTicket({ userId: 'B', ip: 'Z' })).toMatchObject({
      allowed: false,
      scope: 'chat:ticket:user',
    });
  });

  const trusted = readRealtimeProxyProfile({
    REALTIME_TRUST_PROXY: 'true',
    HTTP_TRUST_PROXY_CIDRS: '10.0.0.2',
  });
  it('same untrusted peer cannot rotate ticket buckets; trusted distinct clients remain separate', () => {
    const { limiter } = createLimiter({ proxyProfile: trusted, ticketIpLimit: 1 });
    const consume = (peerAddress: string, forwarded: string, userId: string) =>
      limiter.consumeRealtimeTicket({
        userId,
        ip: limiter.resolveRequestIp({ peerAddress, headers: { 'x-forwarded-for': forwarded } }),
      }).allowed;
    expect(consume('10.0.0.99', '203.0.113.1', 'u1')).toBe(true);
    expect(consume('10.0.0.99', '203.0.113.2', 'u2')).toBe(false);
    expect(consume('10.0.0.2', '203.0.113.1', 'u3')).toBe(true);
    expect(consume('10.0.0.2', '203.0.113.2', 'u4')).toBe(true);
  });

  it('message send는 user/pair/burst dimension을 모두 검사하고 window reset 후 허용한다', () => {
    const { limiter, advance } = createLimiter();

    expect(limiter.consumeMessageSend({ userId: 'user-1', targetUserId: 'user-2' })).toMatchObject({
      allowed: true,
    });
    expect(limiter.consumeMessageSend({ userId: 'user-1', targetUserId: 'user-2' })).toMatchObject({
      allowed: false,
      scope: 'chat:message:burst',
      retryAfterSeconds: 10,
    });

    advance(10_000);
    expect(limiter.consumeMessageSend({ userId: 'user-1', targetUserId: 'user-2' })).toMatchObject({
      allowed: true,
    });
  });

  it('ticket 발급은 user와 ip budget을 함께 소비한다', () => {
    const { limiter } = createLimiter();

    expect(limiter.consumeRealtimeTicket({ userId: 'user-1', ip: '203.0.113.1' })).toMatchObject({
      allowed: true,
    });
    expect(limiter.consumeRealtimeTicket({ userId: 'user-1', ip: '203.0.113.1' })).toMatchObject({
      allowed: false,
      scope: 'chat:ticket:user',
    });
  });

  it('thread subscribe 실패 budget은 반복 unauthorized/invalid churn을 제한한다', () => {
    const { limiter } = createLimiter();

    expect(limiter.consumeThreadSubscription({ socketId: 'socket-1', failed: true })).toMatchObject(
      {
        allowed: true,
      },
    );
    expect(limiter.consumeThreadSubscription({ socketId: 'socket-1', failed: true })).toMatchObject(
      {
        allowed: false,
        scope: 'chat:ws:subscribe:failure',
      },
    );
  });
});
