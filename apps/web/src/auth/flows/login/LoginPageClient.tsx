'use client';

import type { Route } from 'next';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { authApi } from '@/auth/api';
import { forgetFoundLoginEmail, foundLoginEmail } from '@/auth/foundLoginEmail';
import { useRedirectIfAuthenticated } from '@/auth/hooks';
import { INITIAL_LOGIN_FORM_VALUES, LoginScreen, mapLoginRouteStatus } from '@/screens/auth/login';
import { useLoginForm, type LoginFn } from './hooks/useLoginForm';
import { useLoginRedirectTarget } from './hooks/useLoginRedirectTarget';

// The login page's controller: the session check (a signed-in member goes to the arrival screen), the
// form hook and the address's `next` and `reset` decide the state the login screen draws. The screen shows
// while the session is checked, however long that takes, so a member who is not signed in can start at once. Sending
// the login cuts a check still running: its late answer can renew or clear the auth cookies, which would undo the
// cookies the login just set. The journey watches the screen only once the check finds a visitor who is not signed in,
// or once a login sent before the answer cuts the check, so a member passing through to the arrival screen is not
// counted as entering and leaving it. A member who comes from the email finding has the address found in the form, once.
export default function LoginPageClient() {
  const router = useRouter();
  const { sessionStatus, cancelSessionCheck } = useRedirectIfAuthenticated();
  const searchParams = useSearchParams();
  const redirectTarget = useLoginRedirectTarget();
  const routeStatus = mapLoginRouteStatus(searchParams.get('reset'));
  const [loginSent, setLoginSent] = useState(false);
  const [initialEmail] = useState(foundLoginEmail);
  useEffect(forgetFoundLoginEmail, []);
  const login = useCallback<LoginFn>(
    (email, password, rememberMe) => {
      cancelSessionCheck();
      setLoginSent(true);
      return authApi.login(email, password, rememberMe);
    },
    [cancelSessionCheck],
  );
  const loginForm = useLoginForm({
    onLogin: login,
    redirectTarget,
    initialEmail,
    onSuccess: (target) => router.replace(target as Route),
    watchJourney: loginSent || sessionStatus === 'unauthenticated',
  });

  return (
    <LoginScreen
      values={loginForm.values}
      fieldErrors={loginForm.fieldErrors}
      uiError={loginForm.uiError}
      routeStatus={routeStatus}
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
// screen itself. No script listens to it yet, so its form takes no input; the links work.
export function LoginPageFallback() {
  return (
    <LoginScreen
      preparing
      values={INITIAL_LOGIN_FORM_VALUES}
      fieldErrors={{}}
      uiError={null}
      routeStatus={null}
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
