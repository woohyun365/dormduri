import { describe, expect, it } from 'vitest';
import {
  displayIdentityEditUnavailableReasonSchema,
  userDisplayIdentitySchema,
  userAcademicIdentitySchema,
  accountIdentityIncompleteErrorSchema,
  accountIdentitySchema,
} from '@repo/account-contract';

describe('account identity contract', () => {
  it('account identity contract는 display identity와 academic identity를 전용 contract에서 소유한다', () => {
    expect(
      userDisplayIdentitySchema.parse({
        userId: 'user-1',
        nickname: '테스터',
        nicknameSource: 'USER_DISPLAY_IDENTITY',
        nicknameChangedAt: null,
      }),
    ).toMatchObject({ nicknameSource: 'USER_DISPLAY_IDENTITY' });
    expect(displayIdentityEditUnavailableReasonSchema.parse('NICKNAME_COOLDOWN_ACTIVE')).toBe(
      'NICKNAME_COOLDOWN_ACTIVE',
    );

    expect(
      userAcademicIdentitySchema.parse({
        collegeCode: 'CHUNCHEON_IT',
        birthYear: 2002,
      }),
    ).toEqual({ collegeCode: 'CHUNCHEON_IT', birthYear: 2002 });

    expect(
      accountIdentitySchema.parse({
        displayIdentity: {
          userId: 'user-1',
          nickname: '테스터',
          nicknameSource: 'USER_DISPLAY_IDENTITY',
          nicknameChangedAt: null,
        },
        academicIdentity: {
          collegeCode: 'CHUNCHEON_IT',
          birthYear: 2002,
        },
      }),
    ).toMatchObject({
      displayIdentity: { nickname: '테스터' },
      academicIdentity: { collegeCode: 'CHUNCHEON_IT' },
    });
    expect(
      accountIdentityIncompleteErrorSchema.parse({
        code: 'ACCOUNT_IDENTITY_INCOMPLETE',
        error: '계정 identity가 완성되지 않았습니다.',
        invariant: 'USER_DISPLAY_IDENTITY_REQUIRED',
        context: 'current-user',
      }),
    ).toMatchObject({ invariant: 'USER_DISPLAY_IDENTITY_REQUIRED' });
  });
});
