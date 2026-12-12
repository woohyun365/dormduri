import type { ComponentProps } from 'react';
import type { PasswordResetFlowView } from '@/auth/flows/password-reset/PasswordResetFlowView';

export const AUTH_STORY_EMAIL = 'knuStudent@kangwon.ac.kr';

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
