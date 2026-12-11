import { loginCopy } from './loginCopy';

export type LoginRouteStatusVariant = 'success';

export interface LoginRouteStatus {
  variant: LoginRouteStatusVariant;
  title: string;
  message: string;
}

// `reset` is the login address's `reset` query value: password reset sends `?reset=success`.
export function mapLoginRouteStatus(reset: string | null | undefined): LoginRouteStatus | null {
  if (reset !== 'success') return null;

  return {
    variant: 'success',
    title: loginCopy.passwordResetComplete.title,
    message: loginCopy.passwordResetComplete.description,
  };
}
