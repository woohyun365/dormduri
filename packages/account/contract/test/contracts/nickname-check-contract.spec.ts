import { describe, expect, it } from 'vitest';
import {
  currentUserNicknameCheckRejectionReasonSchema,
  currentUserNicknameCheckRequestSchema,
  currentUserNicknameCheckResponseSchema,
} from '@repo/account-contract';

describe('signed-in nickname check contract (settings-hub D-ST3)', () => {
  // 형식 판정은 가입 검사와 같은 정책 owner(서버)가 하므로 요청 schema는 앞뒤 공백·NFKC만 다듬는다.
  it('요청은 닉네임 하나만 받고 형식 판정은 서버에 맡긴다', () => {
    expect(currentUserNicknameCheckRequestSchema.parse({ nickname: ' 테스터 ' })).toEqual({
      nickname: '테스터',
    });
    expect(currentUserNicknameCheckRequestSchema.safeParse({ nickname: 'a' }).success).toBe(true);
    expect(currentUserNicknameCheckRequestSchema.safeParse({ nickname: '   ' }).success).toBe(
      false,
    );
    expect(
      currentUserNicknameCheckRequestSchema.safeParse({ nickname: '테스터', userId: 'u1' }).success,
    ).toBe(false);
  });

  it('응답은 AVAILABLE 또는 REJECTED와 네 이유 가운데 하나다', () => {
    expect(currentUserNicknameCheckRejectionReasonSchema.options).toEqual([
      'INVALID_FORMAT',
      'MODERATION_REJECTED',
      'ALREADY_TAKEN',
      'SAME_AS_CURRENT',
    ]);
    expect(currentUserNicknameCheckResponseSchema.safeParse({ result: 'AVAILABLE' }).success).toBe(
      true,
    );
    for (const reason of currentUserNicknameCheckRejectionReasonSchema.options) {
      expect(
        currentUserNicknameCheckResponseSchema.safeParse({ result: 'REJECTED', reason }).success,
        reason,
      ).toBe(true);
    }
    expect(
      currentUserNicknameCheckResponseSchema.safeParse({ result: 'REJECTED', reason: 'THROTTLED' })
        .success,
    ).toBe(false);
    expect(currentUserNicknameCheckResponseSchema.safeParse({ result: 'REJECTED' }).success).toBe(
      false,
    );
    expect(
      currentUserNicknameCheckResponseSchema.safeParse({
        result: 'AVAILABLE',
        reason: 'ALREADY_TAKEN',
      }).success,
    ).toBe(false);
    expect(
      currentUserNicknameCheckResponseSchema.safeParse({ result: 'AVAILABLE', nickname: '테스터' })
        .success,
    ).toBe(false);
  });
});
