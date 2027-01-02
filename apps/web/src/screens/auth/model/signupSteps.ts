/** The signup steps in order, with the name the step bar shows. */
export const SIGNUP_STEPS = [
  { id: 'EMAIL_VERIFICATION', label: '학교 이메일' },
  { id: 'LEGAL_CONSENT', label: '필수 동의' },
  { id: 'ACCOUNT_CREDENTIALS', label: '로그인 정보' },
  { id: 'ACADEMIC_IDENTITY', label: '학교·기본 정보' },
  { id: 'COMPLETE', label: '가입 완료' },
] as const;

export type SignupStepId = (typeof SIGNUP_STEPS)[number]['id'];

/** The steps of a signup with two addresses. The last screen is none of them: there every step is done. */
export const BOTH_EMAILS_STEPS = [
  { id: 'EMAIL_VERIFICATION', label: '학교 이메일 또는 가입 코드' },
  { id: 'LOGIN_EMAIL', label: '자주 쓰는 이메일' },
  { id: 'LEGAL_CONSENT', label: '필수 동의' },
  { id: 'ACCOUNT_CREDENTIALS', label: '로그인 정보' },
  { id: 'ACADEMIC_IDENTITY', label: '학교·기본 정보' },
] as const;

export type BothEmailsStepId = (typeof BOTH_EMAILS_STEPS)[number]['id'];

/** The step's place in the flow, the first one 1. */
export function signupStepNumber(stepId: SignupStepId): number {
  return SIGNUP_STEPS.findIndex((step) => step.id === stepId) + 1;
}

export function getNextSignupStep(stepId: SignupStepId): SignupStepId {
  return SIGNUP_STEPS[Math.min(signupStepNumber(stepId), SIGNUP_STEPS.length - 1)]!.id;
}

export function getPreviousSignupStep(stepId: SignupStepId): SignupStepId {
  return SIGNUP_STEPS[Math.max(signupStepNumber(stepId) - 2, 0)]!.id;
}
