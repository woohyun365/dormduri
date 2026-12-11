import type { ComponentProps } from 'react';
import { getCollegeCatalog } from '@repo/profile-contract';
import { seedActiveLegalDocumentsBundle } from '@/legal/test-support/legal-seed-documents';
import type { PasswordResetFlowView } from '@/auth/flows/password-reset/PasswordResetFlowView';
import type { SignupAccountData } from '@/auth/flows/signup/model/signup-account.types';
import type { LegalConsentData } from '@/auth/flows/signup/components/LegalConsentStep';

export const AUTH_STORY_EMAIL = 'knuStudent@kangwon.ac.kr';
export const AUTH_STORY_NICKNAME = '다정한강원대친구';

const noop = () => undefined;
const successfulAction = async () => ({ success: true });

export const PASSWORD_RESET_STORY_BASE_ARGS = {
  state: {
    step: 'email',
    operation: 'idle',
    email: AUTH_STORY_EMAIL,
  },
  countdown: {
    countdown: 593,
    isActive: true,
  },
  status: null,
  isSessionUnavailable: false,
  onBackAction: noop,
  onRestartAction: noop,
  onEmailChangeAction: noop,
  onSendCodeAction: noop,
  onGoToLoginAction: noop,
  onVerificationCodeChangeAction: noop,
  onVerifyCodeAction: successfulAction,
  onContinueAfterVerificationAction: noop,
  onNewPasswordChangeAction: noop,
  onConfirmPasswordChangeAction: noop,
  onResetPasswordAction: successfulAction,
  onGoToLoginAfterResetAction: noop,
  onRetrySessionAction: noop,
} satisfies ComponentProps<typeof PasswordResetFlowView>;

// Signup documents from the legal seed (the test-only seed path).
export const SIGNUP_LEGAL_BUNDLE = seedActiveLegalDocumentsBundle();

export const SIGNUP_LEGAL_ACCEPTANCES = {
  termsVersionId: SIGNUP_LEGAL_BUNDLE.termsOfService.id,
  personalDataConsentVersionId: SIGNUP_LEGAL_BUNDLE.personalDataCollectionUseConsent.id,
  ageNoticeVersionId: SIGNUP_LEGAL_BUNDLE.age14OrAboveNotice.id,
  privacyPolicyVersionIdShown: SIGNUP_LEGAL_BUNDLE.privacyPolicy.id,
};

export const SIGNUP_LEGAL_CONSENT = {
  agreeAge: true,
  agreeTerms: true,
  agreePersonalDataCollectionUse: true,
  legalAcceptances: SIGNUP_LEGAL_ACCEPTANCES,
} satisfies LegalConsentData;

export const SIGNUP_BASIC_INFO = {
  nickname: AUTH_STORY_NICKNAME,
  password: '',
  passwordConfirm: '',
  gender: 'M',
  campus: 'CHUNCHEON',
  collegeCode: getCollegeCatalog('CHUNCHEON')[0]?.code ?? null,
  birthYear: new Date().getFullYear() - 22,
} satisfies SignupAccountData;
