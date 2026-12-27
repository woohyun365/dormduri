import { describe, expect, it } from 'vitest';
import { accountDeletionReasonSchema, requestAccountDeletionSchema } from '@repo/account-contract';

const password = 'current-password';

describe('account deletion contract', () => {
  it('이유 없이도 탈퇴를 요청할 수 있다', () => {
    expect(requestAccountDeletionSchema.parse({ password })).toEqual({ password });
  });

  it('여덟 이유 가운데 하나를 함께 보낼 수 있다', () => {
    expect(accountDeletionReasonSchema.options).toHaveLength(8);
    for (const reason of accountDeletionReasonSchema.options) {
      expect(requestAccountDeletionSchema.parse({ password, reason })).toEqual({
        password,
        reason,
      });
    }
  });

  it.each([
    ['목록 밖 이유', { password, reason: 'NOT_CHOSEN' }],
    ['빈 이유', { password, reason: '' }],
    ['null 이유', { password, reason: null }],
    ['이유 여러 개', { password, reason: ['OTHER', 'RARELY_USED'] }],
    ['직접 쓴 글', { password, reason: 'OTHER', detail: '글' }],
    ['비밀번호 없는 요청', { reason: 'OTHER' }],
  ])('%s: 거부한다', (_, request) => {
    expect(requestAccountDeletionSchema.safeParse(request).success).toBe(false);
  });
});
