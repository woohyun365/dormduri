'use client';

import type { Route } from 'next';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRedirectIfAuthenticated } from '@/auth/hooks';
import { INITIAL_LOGIN_FORM_VALUES, LoginScreen, mapLoginRouteStatus } from '@/screens/auth';
import { useLoginForm } from './hooks/useLoginForm';
import { useLoginRedirectTarget } from './hooks/useLoginRedirectTarget';

// The login page's controller: the session check (a signed-in member goes to the arrival screen, VL-20), the
// form hook and the address's `next` and `reset` decide the state the login screen draws. The screen shows
// while the session is checked, so a member who is not signed in can start at once; a check that fails keeps
// the cookie and the form (VL-14).
export default function LoginPageClient() {
  const router = useRouter();
  const { sessionStatus } = useRedirectIfAuthenticated();
  const searchParams = useSearchParams();
  const redirectTarget = useLoginRedirectTarget();
  const routeStatus = mapLoginRouteStatus(searchParams.get('reset'));
  const loginForm = useLoginForm({
    redirectTarget,
    onSuccess: (target) => router.replace(target as Route),
  });

  return (
    <LoginScreen
      values={loginForm.values}
      fieldErrors={loginForm.fieldErrors}
      uiError={loginForm.uiError}
      routeStatus={routeStatus}
      sessionUnavailable={sessionStatus === 'unavailable'}
      submitting={loginForm.isSubmitting}
      redirecting={loginForm.redirectState.isRedirecting || sessionStatus === 'authenticated'}
      locked={loginForm.isLocked}
      waiting={loginForm.isThrottled}
      waitSeconds={loginForm.cooldownSeconds}
      lastInvalidField={loginForm.lastInvalidField}
      invalidSubmitCount={loginForm.invalidSubmitCount}
      onEmailChange={loginForm.setEmail}
      onPasswordChange={loginForm.setPassword}
      onRememberMeChange={loginForm.setRememberMe}
      onSubmit={loginForm.handleSubmit}
    />
  );
}

function ignore() {}

// The page's first paint before the address is read: the same screen, empty, so the server HTML is the login
// screen itself.
export function LoginPageFallback() {
  return (
    <LoginScreen
      values={INITIAL_LOGIN_FORM_VALUES}
      fieldErrors={{}}
      uiError={null}
      routeStatus={null}
      sessionUnavailable={false}
      submitting={false}
      redirecting={false}
      locked={false}
      waiting={false}
      waitSeconds={0}
      lastInvalidField={null}
      invalidSubmitCount={0}
      onEmailChange={ignore}
      onPasswordChange={ignore}
      onRememberMeChange={ignore}
      onSubmit={ignore}
    />
  );
}
