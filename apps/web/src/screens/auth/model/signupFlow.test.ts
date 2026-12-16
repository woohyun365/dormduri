import { describe, expect, it } from 'vitest';
import type { SignupFailure } from './signupFailure';
import { initialSignupFlowState, signupFlowReducer, type SignupFlowState } from './signupFlow';

const VERIFIED_AT = '2026-07-27T00:00:00.000Z';

function reduce(actions: Parameters<typeof signupFlowReducer>[1][]): SignupFlowState {
  return actions.reduce(signupFlowReducer, initialSignupFlowState);
}

describe('signupFlowReducer', () => {
  it('next/back으로 final 5-step flow를 이동한다', () => {
    const legal = signupFlowReducer(initialSignupFlowState, { type: 'GO_NEXT' });
    const credentials = signupFlowReducer(legal, { type: 'GO_NEXT' });
    const academic = signupFlowReducer(credentials, { type: 'GO_NEXT' });
    const backToCredentials = signupFlowReducer(academic, { type: 'GO_BACK' });

    expect(legal.currentStepId).toBe('LEGAL_CONSENT');
    expect(credentials.currentStepId).toBe('ACCOUNT_CREDENTIALS');
    expect(academic.currentStepId).toBe('ACADEMIC_IDENTITY');
    expect(backToCredentials.currentStepId).toBe('ACCOUNT_CREDENTIALS');
  });

  it('인증 proof 만료는 이메일 단계로 초기화하고 만료 진입 사유를 보존한다', () => {
    const academic = reduce([{ type: 'GO_NEXT' }, { type: 'GO_NEXT' }, { type: 'GO_NEXT' }]);
    const expired = signupFlowReducer(academic, { type: 'EMAIL_PROOF_EXPIRED' });

    expect(expired).toMatchObject({
      currentStepId: 'EMAIL_VERIFICATION',
      isEmailVerified: false,
      emailVerifiedAt: null,
      recoveryReason: 'EMAIL_PROOF_EXPIRED',
      submitStatus: 'idle',
      failure: null,
    });
  });

  it('field failure는 해당 입력 단계와 필드 오류로 복구한다', () => {
    const state = signupFlowReducer(initialSignupFlowState, {
      type: 'SUBMIT_FAILED',
      failure: {
        kind: 'field_error',
        targetStepId: 'ACCOUNT_CREDENTIALS',
        fieldErrors: { nickname: '이미 사용 중인 닉네임입니다.' },
      },
    });

    expect(state).toMatchObject({
      currentStepId: 'ACCOUNT_CREDENTIALS',
      submitStatus: 'failed',
      failure: {
        kind: 'field_error',
        fieldErrors: { nickname: '이미 사용 중인 닉네임입니다.' },
      },
    });
  });

  it.each([
    { kind: 'already_registered' },
    {
      kind: 'field_error',
      targetStepId: 'EMAIL_VERIFICATION',
      fieldErrors: { email: '이메일을 다시 확인해주세요.' },
    },
  ] satisfies SignupFailure[])(
    '$kind 이메일 실패는 인증 proof를 버리고 이메일 단계에서 다시 시작한다',
    (failure) => {
      const failed = reduce([
        { type: 'EMAIL_VERIFIED', verifiedAt: VERIFIED_AT },
        { type: 'GO_NEXT' },
        { type: 'SUBMIT_FAILED', failure },
      ]);

      expect(failed).toMatchObject({
        currentStepId: 'EMAIL_VERIFICATION',
        isEmailVerified: false,
        emailVerifiedAt: null,
        failure,
      });
    },
  );

  it('베타 허용 목록 밖 거절(not_invited)은 인증 proof를 버리고 이메일 단계에서 다시 시작한다', () => {
    const failure = { kind: 'not_invited' } satisfies SignupFailure;
    const failed = reduce([
      { type: 'EMAIL_VERIFIED', verifiedAt: VERIFIED_AT },
      { type: 'GO_NEXT' },
      { type: 'SUBMIT_FAILED', failure },
    ]);

    expect(failed).toMatchObject({
      currentStepId: 'EMAIL_VERIFICATION',
      isEmailVerified: false,
      emailVerifiedAt: null,
      failure,
    });
  });

  it('다른 이메일로 다시 시작하면 앞 이메일의 인증과 안내를 버린다', () => {
    const restarted = reduce([
      { type: 'EMAIL_PROOF_EXPIRED' },
      { type: 'EMAIL_VERIFIED', verifiedAt: VERIFIED_AT },
      { type: 'EMAIL_ENTRY_RESTARTED' },
    ]);

    expect(restarted).toMatchObject({
      currentStepId: 'EMAIL_VERIFICATION',
      isEmailVerified: false,
      emailVerifiedAt: null,
      recoveryReason: null,
    });
  });

  it('단계를 한 번이라도 옮겼을 때만 도착한 단계로 본다', () => {
    const verified = reduce([{ type: 'EMAIL_VERIFIED', verifiedAt: VERIFIED_AT }]);
    expect(verified.hasMoved).toBe(false);

    const returned = [{ type: 'GO_NEXT' }, { type: 'GO_BACK' }] as const;
    expect(returned.reduce(signupFlowReducer, verified).hasMoved).toBe(true);
  });

  it('legal stale이면 약관 단계로 이동하고 재확인 상태를 구조화한다', () => {
    const state = reduce([
      { type: 'GO_NEXT' },
      { type: 'GO_NEXT' },
      { type: 'LEGAL_ACCEPTANCES_STALE' },
    ]);

    expect(state.currentStepId).toBe('LEGAL_CONSENT');
    expect(state.requiresLegalReconfirmation).toBe(true);
    expect(state.submitStatus).toBe('idle');
  });

  it('complete 이후 back/next/submit failure는 no-op이다', () => {
    const complete = signupFlowReducer(initialSignupFlowState, { type: 'SUBMIT_SUCCEEDED' });
    const afterBack = signupFlowReducer(complete, { type: 'GO_BACK' });
    const afterNext = signupFlowReducer(afterBack, { type: 'GO_NEXT' });
    const afterFailure = signupFlowReducer(afterNext, {
      type: 'SUBMIT_FAILED',
      failure: { kind: 'server' },
    });

    expect(afterFailure).toEqual(complete);
  });
});
