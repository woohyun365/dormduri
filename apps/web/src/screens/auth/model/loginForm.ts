import { validateKnuEmailFormat as validateKnuEmail } from '@repo/account-contract';

export interface LoginFormValues {
  email: string;
  password: string;
  rememberMe: boolean;
}

export interface LoginFieldErrors {
  email?: string;
  password?: string;
}

export type LoginInvalidField = keyof LoginFieldErrors;

export type LoginUiStatus =
  | 'idle'
  | 'submitting'
  | 'success'
  | 'invalid'
  | 'locked'
  | 'throttled'
  | 'capacity'
  | 'restricted'
  | 'network-error'
  | 'server-error';

export interface LoginUiErrorState {
  status: Exclude<LoginUiStatus, 'idle' | 'submitting' | 'success'>;
  message: string;
  lockedEmail?: string;
  remainingSeconds?: number;
  retryAfterSeconds?: number;
  /** A restricted account: until when, that its end is not set, or that it does not end. */
  period?: string;
}

export const INITIAL_LOGIN_FORM_VALUES: LoginFormValues = {
  email: '',
  password: '',
  rememberMe: false,
};

export function validateLoginForm(values: LoginFormValues): LoginFieldErrors {
  const email = validateKnuEmail(values.email);
  const password = values.password ? '' : '비밀번호를 입력해주세요.';

  return {
    ...(email ? { email } : {}),
    ...(password ? { password } : {}),
  };
}

export function hasLoginFieldErrors(errors: LoginFieldErrors): boolean {
  return Boolean(errors.email || errors.password);
}
