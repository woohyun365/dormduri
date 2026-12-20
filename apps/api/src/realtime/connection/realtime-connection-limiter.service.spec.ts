import { describe, expect, it } from 'vitest';
import { createRealtimePlatformSettings } from '../realtime-platform.config.js';
import { RealtimeConnectionLimiterService } from './realtime-connection-limiter.service.js';

function createLimiter(env: Record<string, string> = {}) {
  let nowMs = 1_000;
  const limiter = new RealtimeConnectionLimiterService(
    createRealtimePlatformSettings({
      REALTIME_WS_CONNECT_IP_LIMIT: '1',
      REALTIME_WS_CONNECT_USER_LIMIT: '1',
      REALTIME_WS_CONCURRENT_USER_LIMIT: '1',
      ...env,
    }),
  );
  limiter.setClockForTest(() => nowMs);

  return {
    limiter,
    advance: (ms: number) => {
      nowMs += ms;
    },
  };
}

describe('RealtimeConnectionLimiterService', () => {
  it('socket count는 2→1→0으로 감소하고 zero/unknown 해제는 다른 user에 영향을 주지 않는다', () => {
    const { limiter } = createLimiter({ REALTIME_WS_CONCURRENT_USER_LIMIT: '2' });
    const user = { userId: 'user-1' };
    expect(limiter.tryRegisterUserSocket(user).allowed).toBe(true);
    expect(limiter.tryRegisterUserSocket(user).allowed).toBe(true);
    expect(limiter.tryRegisterUserSocket({ userId: 'user-2' }).allowed).toBe(true);
    expect(limiter.tryRegisterUserSocket(user).allowed).toBe(false);
    expect(limiter.getUserSocketCountForTest(user.userId)).toBe(2);

    limiter.unregisterUserSocket(user);
    expect(limiter.getUserSocketCountForTest(user.userId)).toBe(1);
    limiter.unregisterUserSocket(user);
    expect(limiter.getUserSocketCountForTest(user.userId)).toBe(0);
    limiter.unregisterUserSocket(user);
    limiter.unregisterUserSocket({ userId: 'unknown' });
    expect(limiter.getUserSocketCountForTest(user.userId)).toBe(0);
    expect(limiter.getUserSocketCountForTest('unknown')).toBe(0);
    expect(limiter.getUserSocketCountForTest('user-2')).toBe(1);
    expect(limiter.tryRegisterUserSocket(user).allowed).toBe(true);
  });

  it('gateway connect와 concurrent socket budget은 HTTP throttler와 별도로 관리한다', () => {
    const { limiter } = createLimiter();

    expect(limiter.consumeConnectIp({ ip: '203.0.113.2' })).toMatchObject({ allowed: true });
    expect(limiter.consumeConnectIp({ ip: '203.0.113.2' })).toMatchObject({
      allowed: false,
      scope: 'realtime:connect:ip',
    });
    expect(limiter.tryRegisterUserSocket({ userId: 'user-1' })).toMatchObject({ allowed: true });
    expect(limiter.tryRegisterUserSocket({ userId: 'user-1' })).toMatchObject({
      allowed: false,
      scope: 'realtime:connect:concurrent-user',
    });
    limiter.unregisterUserSocket({ userId: 'user-1' });
    expect(limiter.tryRegisterUserSocket({ userId: 'user-1' })).toMatchObject({ allowed: true });
  });

  it('connect user budget은 user마다 window 안에서 제한하고 reset 후 허용한다', () => {
    const { limiter, advance } = createLimiter();

    expect(limiter.consumeConnectUser({ userId: 'user-1' })).toMatchObject({ allowed: true });
    expect(limiter.consumeConnectUser({ userId: 'user-1' })).toMatchObject({
      allowed: false,
      scope: 'realtime:connect:user',
      retryAfterSeconds: 60,
    });
    expect(limiter.consumeConnectUser({ userId: 'user-2' })).toMatchObject({ allowed: true });

    advance(60_000);
    expect(limiter.consumeConnectUser({ userId: 'user-1' })).toMatchObject({ allowed: true });
  });

  it('ticket 발급은 user와 IP budget이 모두 남을 때만 둘을 함께 소비한다', () => {
    const { limiter, advance } = createLimiter({
      REALTIME_TICKET_USER_LIMIT: '1',
      REALTIME_TICKET_IP_LIMIT: '1',
    });

    expect(limiter.consumeTicket({ userId: 'A', ip: 'X' })).toMatchObject({ allowed: true });
    // The IP bucket refuses B, and B's user bucket stays unspent.
    expect(limiter.consumeTicket({ userId: 'B', ip: 'X' })).toMatchObject({
      allowed: false,
      scope: 'realtime:ticket:ip',
      retryAfterSeconds: 60,
    });
    expect(limiter.consumeTicket({ userId: 'B', ip: 'Y' })).toMatchObject({ allowed: true });
    expect(limiter.consumeTicket({ userId: 'B', ip: 'Z' })).toMatchObject({
      allowed: false,
      scope: 'realtime:ticket:user',
    });

    advance(60_000);
    expect(limiter.consumeTicket({ userId: 'B', ip: 'Z' })).toMatchObject({ allowed: true });
  });

  it('ticket budget은 연결 budget과 따로 센다', () => {
    const { limiter } = createLimiter({ REALTIME_TICKET_USER_LIMIT: '1' });

    expect(limiter.consumeConnectUser({ userId: 'user-1' })).toMatchObject({ allowed: true });
    expect(limiter.consumeTicket({ userId: 'user-1', ip: '203.0.113.2' })).toMatchObject({
      allowed: true,
    });
    expect(limiter.consumeConnectIp({ ip: '203.0.113.2' })).toMatchObject({ allowed: true });
  });
});
