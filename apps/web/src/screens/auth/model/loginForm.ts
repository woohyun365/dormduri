import { emailSchema } from '@repo/account-contract';
import { loginCopy } from './loginCopy';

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

// Login checks the address's form only, as the API does (emailSchema): which addresses may join is the rule of signup
// and the code requests, and an account that is not a school address (the operations check account, account.md AC-R20)
// signs in on this screen too. The service answers an unknown address like a wrong password (AU-R28).
function validateLoginEmail(email: string): string {
  if (!email.trim()) return '이메일을 입력해주세요.';
  return emailSchema.safeParse(email).success ? '' : loginCopy.emailFormat;
}

export function validateLoginForm(values: LoginFormValues): LoginFieldErrors {
  const email = validateLoginEmail(values.email);
  const password = values.password ? '' : '비밀번호를 입력해주세요.';

  return {
    ...(email ? { email } : {}),
    ...(password ? { password } : {}),
  };
}

export function hasLoginFieldErrors(errors: LoginFieldErrors): boolean {
  return Boolean(errors.email || errors.password);
}
