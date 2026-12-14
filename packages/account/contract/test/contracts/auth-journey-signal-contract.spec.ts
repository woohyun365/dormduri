import { describe, expect, it } from 'vitest';
import {
  AUTH_JOURNEY_SIGNAL_STEPS,
  authJourneySignalRequestSchema,
  authJourneySignalStepSchema,
} from '@repo/account-contract';

describe('auth journey signal contract', () => {
  it('browser 여정 단계는 로그인·비밀번호 변경 화면과 가입 네 단계의 진입·떠남만이다', () => {
    expect([...AUTH_JOURNEY_SIGNAL_STEPS]).toEqual([
      'login_entered',
      'login_left',
      'password_change_entered',
      'password_change_left',
      'signup_email_verification_entered',
      'signup_email_verification_left',
      'signup_legal_consent_entered',
      'signup_legal_consent_left',
      'signup_account_credentials_entered',
      'signup_account_credentials_left',
      'signup_academic_identity_entered',
      'signup_academic_identity_left',
    ]);
  });

  it('가입 완료는 API가 세므로 browser 단계에 없다', () => {
    expect(authJourneySignalStepSchema.safeParse('signup_complete_entered').success).toBe(false);
    expect(authJourneySignalStepSchema.safeParse('signup_complete_left').success).toBe(false);
  });

  it('신호 요청은 단계 이름 하나만 받는다', () => {
    expect(authJourneySignalRequestSchema.parse({ step: 'login_entered' })).toEqual({
      step: 'login_entered',
    });
    for (const body of [
      {},
      { step: 'LOGIN_ENTERED' },
      { step: 'login_entered', userId: 'user-1' },
      { step: 'login_entered', email: 'student@kangwon.ac.kr' },
      { step: ['login_entered'] },
    ]) {
      expect(authJourneySignalRequestSchema.safeParse(body).success).toBe(false);
    }
  });
});
