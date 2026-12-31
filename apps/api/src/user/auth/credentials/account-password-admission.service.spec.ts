import { describe, expect, it, vi } from 'vitest';
import { AccountPasswordAdmission } from './account-password-admission.service.js';

const settings = {
  authChangePasswordLimit: 3,
  authChangePasswordWindowSeconds: 60,
  persistenceHmacSecret: 'test-auth-persistence-secret',
};

function admission(isBlocked: boolean) {
  const increment = vi.fn().mockResolvedValue({
    totalHits: 1,
    timeToExpire: 60,
    isBlocked,
    timeToBlockExpire: isBlocked ? 42 : 0,
  });
  return { increment, service: new AccountPasswordAdmission({ increment }, settings as never) };
}

describe('AccountPasswordAdmission', () => {
  it('비밀번호 변경과 같은 한도를 회원마다 따로, 회원 id가 드러나지 않는 key로 센다', async () => {
    const { increment, service } = admission(false);

    await service.assertAllowed('user-1');
    await service.assertAllowed('user-1');
    await service.assertAllowed('user-2');

    const keys = increment.mock.calls.map(([key]) => key as string);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(keys.join()).not.toMatch(/user-1|user-2/u);
    expect(increment).toHaveBeenLastCalledWith(
      keys[2],
      60_000,
      3,
      60_000,
      'account-password-member',
    );
  });

  it('한도를 넘으면 기다릴 시간을 담아 거절한다', async () => {
    const { service } = admission(true);

    await expect(service.assertAllowed('user-1')).rejects.toMatchObject({
      status: 429,
      response: { code: 'AUTH_ACCOUNT_PASSWORD_THROTTLED', retryAfterSeconds: 42 },
    });
  });
});
