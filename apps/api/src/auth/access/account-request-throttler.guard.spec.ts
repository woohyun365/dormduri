import type { ExecutionContext, Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Throttle, ThrottlerException, ThrottlerStorageService } from '@nestjs/throttler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OptionalAuth,
  Public,
  RequireCapability,
} from '#platform/security/access/auth-access.decorator.js';
import { AuthLoginMetricsService } from '../login-attempts/auth-login-metrics.service.js';
import { AuthLoginThrottlerGuard } from '../login-attempts/network-throttle/auth-login-throttler.guard.js';
import { buildAuthThrottlerOptions } from '../login-attempts/network-throttle/auth-throttle.options.js';
import { AccountRequestThrottlerGuard } from './account-request-throttler.guard.js';

const ROUTE_LIMIT = 60;
const ADDRESS_LIMIT = 3_000;
const ADDRESS = '203.0.113.30';
const SESSION = `Bearer v1.session-1.${'s'.repeat(43)}`;

class RoutesFixture {
  @RequireCapability()
  read(this: void) {}

  @RequireCapability()
  otherRead(this: void) {}

  @RequireCapability()
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  limited(this: void) {}

  @OptionalAuth()
  optional(this: void) {}

  @Public()
  open(this: void) {}
}

interface Sent {
  route: keyof RoutesFixture;
  accountId?: string;
  authorization?: string;
}

describe('AccountRequestThrottlerGuard와 AuthLoginThrottlerGuard의 회원 요청 한도', () => {
  let storage: ThrottlerStorageService;
  let addressGuard: AuthLoginThrottlerGuard;
  let accountGuard: AccountRequestThrottlerGuard;
  let header: ReturnType<typeof vi.fn>;
  const recordMemberThrottle = vi.fn();

  beforeEach(async () => {
    storage = new ThrottlerStorageService();
    header = vi.fn();
    recordMemberThrottle.mockReset();
    const metrics = new AuthLoginMetricsService();
    vi.spyOn(metrics, 'recordMemberThrottle').mockImplementation(recordMemberThrottle);
    const create = async <T extends AuthLoginThrottlerGuard | AccountRequestThrottlerGuard>(
      Guard: Type<T>,
    ) => {
      const options = buildAuthThrottlerOptions({
        authThrottleLimit: ROUTE_LIMIT,
        authLoginBurstLimit: 30,
        authLoginBurstWindowSeconds: 60,
        authLoginSustainedLimit: 120,
        authLoginSustainedWindowSeconds: 600,
      });
      const guard = new Guard(options, storage, new Reflector(), metrics);
      await guard.onModuleInit();
      return guard;
    };
    addressGuard = await create(AuthLoginThrottlerGuard);
    accountGuard = await create(AccountRequestThrottlerGuard);
  });

  afterEach(() => {
    storage.onApplicationShutdown();
  });

  /** One request through both guards; the account is the one authentication would have set between them. */
  async function send({ route, accountId, authorization = SESSION }: Sent): Promise<string> {
    const request = {
      ip: ADDRESS,
      headers: { authorization },
      ...(accountId ? { authUser: { id: accountId } } : {}),
    };
    const context = {
      getClass: () => RoutesFixture,
      getHandler: () => RoutesFixture.prototype[route],
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ header }) }),
    } as unknown as ExecutionContext;
    try {
      await addressGuard.canActivate(context);
    } catch (error) {
      expect(error).toBeInstanceOf(ThrottlerException);
      return 'address';
    }
    try {
      await accountGuard.canActivate(context);
    } catch (error) {
      expect(error).toBeInstanceOf(ThrottlerException);
      return 'account';
    }
    return 'ok';
  }

  async function repeat(count: number, sent: Sent) {
    const results: string[] = [];
    for (let index = 0; index < count; index += 1) {
      results.push(await send(sent));
    }
    return results;
  }

  it('같은 주소의 회원마다 route 한도를 따로 세고 넘은 계정만 막는다', async () => {
    expect(new Set(await repeat(ROUTE_LIMIT, { route: 'read', accountId: 'first' }))).toEqual(
      new Set(['ok']),
    );

    expect(await send({ route: 'read', accountId: 'first' })).toBe('account');
    expect(await send({ route: 'otherRead', accountId: 'first' })).toBe('ok');
    expect(await send({ route: 'read', accountId: 'second' })).toBe('ok');
    expect(recordMemberThrottle.mock.calls).toEqual([['account']]);
    expect(header).toHaveBeenCalledWith('Retry-After', 60);
  });

  it('route가 따로 정한 한도도 계정마다 센다', async () => {
    await repeat(5, { route: 'limited', accountId: 'first' });

    expect(await send({ route: 'limited', accountId: 'first' })).toBe('account');
    expect(await send({ route: 'limited', accountId: 'second' })).toBe('ok');
  });

  it('session을 실은 요청은 확인 전에 주소마다 모든 route를 합쳐 3,000회까지 받는다', async () => {
    for (let index = 0; index < ADDRESS_LIMIT; index += 1) {
      const route = (['read', 'otherRead', 'limited'] as const)[index % 3]!;
      const result = await send({ route, accountId: `member-${index}` });
      if (result !== 'ok') {
        throw new Error(`request ${index + 1} was refused by ${result}`);
      }
    }
    header.mockClear();

    expect(await send({ route: 'read', accountId: 'one-more' })).toBe('address');
    expect(recordMemberThrottle.mock.calls).toEqual([['address_session']]);
    expect(header.mock.calls).toEqual([['Retry-After', 60]]);
    expect(await send({ route: 'read', authorization: 'Bearer malformed' })).toBe('ok');
    expect(await send({ route: 'open' })).toBe('ok');
  });

  it.each([
    ['session이 없는 요청', { route: 'read', authorization: '' }],
    ['형식이 틀린 session', { route: 'read', authorization: 'Bearer malformed' }],
    ['session을 실은 공개 route', { route: 'open' }],
  ] as const)('%s은 주소마다 route 한도로 세고 두 번 세지 않는다', async (_label, sent) => {
    expect(new Set(await repeat(ROUTE_LIMIT, sent))).toEqual(new Set(['ok']));
    expect(await send(sent)).toBe('address');
    expect(recordMemberThrottle).not.toHaveBeenCalled();
  });

  it('optional route에서 거절된 session은 session이 없는 요청과 함께 주소로 센다', async () => {
    await repeat(ROUTE_LIMIT - 1, { route: 'optional' });
    expect(await send({ route: 'optional', authorization: '' })).toBe('ok');

    expect(await send({ route: 'optional' })).toBe('account');
    expect(await send({ route: 'optional', authorization: '' })).toBe('address');
    expect(await send({ route: 'optional', accountId: 'first' })).toBe('ok');
    expect(recordMemberThrottle).not.toHaveBeenCalled();
  });
});
