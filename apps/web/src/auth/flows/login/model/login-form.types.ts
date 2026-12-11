import type { FormEvent } from 'react';
import type { LoginResponse } from '@repo/account-contract';
import type { LoginFormValues } from '@/screens/auth';

// The form's values, errors and result states are the screen model's (src/screens/auth/model/loginForm.ts).
// The types below belong to the controller: the submit event, the login call and the redirect.
export type {
  LoginFieldErrors,
  LoginFormValues,
  LoginInvalidField,
  LoginUiErrorState,
  LoginUiStatus,
} from '@/screens/auth';

export type LoginFormSubmitEvent = FormEvent<HTMLFormElement>;

export type LoginFn = (
  email: LoginFormValues['email'],
  password: LoginFormValues['password'],
  rememberMe: LoginFormValues['rememberMe'],
) => Promise<LoginResponse>;

export type LoginSubmitResult = Awaited<ReturnType<LoginFn>>;

export type LoginSuccessHandler = (target: string) => void;

export interface LoginRedirectState {
  isRedirecting: boolean;
  target: string | null;
}
