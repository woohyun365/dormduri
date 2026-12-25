import { HttpException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DisplayIdentityNicknamePolicyError } from '../identity/display/display-identity-nickname-policy.service.js';
import { CurrentUserNicknameCheckQuery } from './current-user-nickname-check.query.js';

describe('CurrentUserNicknameCheckQuery', () => {
  const calls: string[] = [];
  const parsed = { value: '새이름', normalized: '새이름', script: 'HANGUL' as const };
  const admission = { consume: vi.fn() };
  const nicknamePolicy = {
    parse: vi.fn(),
    assertModerationAccepted: vi.fn(),
    assertAvailable: vi.fn(),
    validate: vi.fn(),
  };
  const prisma = { userDisplayIdentity: { findUnique: vi.fn() } };
  const replacedNickname = { assertNotReplaced: vi.fn() };
  const query = new CurrentUserNicknameCheckQuery(
    prisma as never,
    nicknamePolicy as never,
    admission as never,
    replacedNickname as never,
  );

  function recordCall(name: string, value?: unknown) {
    return () => {
      calls.push(name);
      return value;
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    calls.length = 0;
    admission.consume.mockImplementation(recordCall('admission', Promise.resolve(null)));
    nicknamePolicy.parse.mockImplementation(recordCall('parse', parsed));
    prisma.userDisplayIdentity.findUnique.mockImplementation(
      recordCall(
        'current',
        Promise.resolve({ userId: 'user-1', nickname: '지금이름', nicknameNormalized: '지금이름' }),
      ),
    );
    nicknamePolicy.assertModerationAccepted.mockImplementation(
      recordCall('moderation', Promise.resolve()),
    );
    nicknamePolicy.assertAvailable.mockImplementation(recordCall('available', Promise.resolve()));
  });

  it('spends the budget, then asks the shared nickname policy in the save order', async () => {
    await expect(query.execute('user-1', ' 새이름 ')).resolves.toEqual({ result: 'AVAILABLE' });

    expect(calls).toEqual(['admission', 'parse', 'current', 'moderation', 'available']);
    expect(admission.consume).toHaveBeenCalledWith('user-1');
    expect(nicknamePolicy.parse).toHaveBeenCalledWith(' 새이름 ');
    expect(prisma.userDisplayIdentity.findUnique).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(nicknamePolicy.assertModerationAccepted).toHaveBeenCalledWith(parsed);
    expect(nicknamePolicy.assertAvailable).toHaveBeenCalledWith(parsed, {
      excludeUserId: 'user-1',
    });
    expect(nicknamePolicy.validate).not.toHaveBeenCalled();
  });

  it('refuses a spent budget with 429 before the policy reads anything', async () => {
    admission.consume.mockImplementation(recordCall('admission', Promise.resolve(42)));

    const error = await query.execute('user-1', '새이름').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
    expect((error as HttpException).getResponse()).toMatchObject({
      success: false,
      code: 'TOO_MANY_REQUESTS',
      retryAfterSeconds: 42,
    });
    expect(calls).toEqual(['admission']);
  });

  it.each([
    ['INVALID_FORMAT', 'parse', ['admission', 'parse']],
    [
      'MODERATION_REJECTED',
      'assertModerationAccepted',
      ['admission', 'parse', 'current', 'moderation'],
    ],
    [
      'ALREADY_TAKEN',
      'assertAvailable',
      ['admission', 'parse', 'current', 'moderation', 'available'],
    ],
  ] as const)(
    'answers the policy rejection %s as its reason',
    async (reason, method, expectedCalls) => {
      nicknamePolicy[method].mockImplementation(() => {
        calls.push(expectedCalls.at(-1)!);
        throw new DisplayIdentityNicknamePolicyError(reason, 'rejected');
      });

      await expect(query.execute('user-1', '새이름')).resolves.toEqual({
        result: 'REJECTED',
        reason,
      });
      expect(calls).toEqual(expectedCalls);
    },
  );

  it('answers the nickname an operator replaced as a blocked word, before availability', async () => {
    replacedNickname.assertNotReplaced.mockRejectedValueOnce(
      new DisplayIdentityNicknamePolicyError('MODERATION_REJECTED', 'rejected'),
    );

    await expect(query.execute('user-1', '새이름')).resolves.toEqual({
      result: 'REJECTED',
      reason: 'MODERATION_REJECTED',
    });
    expect(replacedNickname.assertNotReplaced).toHaveBeenCalledExactlyOnceWith(
      prisma,
      'user-1',
      parsed,
    );
    expect(nicknamePolicy.assertAvailable).not.toHaveBeenCalled();
  });

  it('answers the current nickname as SAME_AS_CURRENT before moderation and availability', async () => {
    prisma.userDisplayIdentity.findUnique.mockImplementation(
      recordCall(
        'current',
        Promise.resolve({ userId: 'user-1', nickname: '새이름', nicknameNormalized: '새이름' }),
      ),
    );

    await expect(query.execute('user-1', '새이름')).resolves.toEqual({
      result: 'REJECTED',
      reason: 'SAME_AS_CURRENT',
    });
    expect(calls).toEqual(['admission', 'parse', 'current']);
  });

  it('lets an error that is not a policy rejection through', async () => {
    const failure = new Error('moderation terms unavailable');
    nicknamePolicy.assertModerationAccepted.mockRejectedValue(failure);

    await expect(query.execute('user-1', '새이름')).rejects.toBe(failure);
  });

  it('fails closed when the member has no display identity row', async () => {
    prisma.userDisplayIdentity.findUnique.mockResolvedValue(null);

    await expect(query.execute('user-1', '새이름')).rejects.toThrow(
      'display identity row is required',
    );
    expect(nicknamePolicy.assertModerationAccepted).not.toHaveBeenCalled();
  });
});
