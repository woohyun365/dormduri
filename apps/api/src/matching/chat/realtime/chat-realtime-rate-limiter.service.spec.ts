import { describe, expect, it } from 'vitest';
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
    wsSubscribeSocketLimit: 2,
    wsSubscribeSocketWindowMs: 60_000,
    wsSubscribeFailureLimit: 1,
    wsSubscribeFailureWindowMs: 60_000,
    ...overrides,
  };
}

function createLimiter(overrides: Record<string, unknown> = {}) {
  let nowMs = 1_000;
  const limiter = new ChatRealtimeRateLimiterService(createSettings(overrides));
  limiter.setClockForTest(() => nowMs);

  return {
    limiter,
    advance: (ms: number) => {
      nowMs += ms;
    },
  };
}

describe('ChatRealtimeRateLimiterService', () => {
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
