'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { authApi } from '@/auth/api';
import { LOGIN_LOCKOUT_SECONDS, type LoginResponse } from '@repo/account-contract';
import { useAuthCountdown } from '@/auth/hooks';
import { watchJourneyScreen } from '@/observability/journey/journey-signal.client';
import { withActionSpan } from '@/observability/sentry/action-span';
import { AUTH_ARRIVAL_PATH, reconsentPathFor, restrictedTargetFor } from '@/screens/auth';
import {
  hasLoginFieldErrors,
  INITIAL_LOGIN_FORM_VALUES,
  mapLoginResponseToErrorState,
  mapLoginThrownErrorToErrorState,
  validateLoginForm,
  type LoginFieldErrors,
  type LoginFormValues,
  type LoginInvalidField,
  type LoginUiErrorState,
} from '@/screens/auth/login';

// The form's values, errors and result states are the screen model's (src/screens/auth/model/loginForm.ts).
// The types below belong to the controller: the submit event, the login call and the redirect.
export type LoginFormSubmitEvent = FormEvent<HTMLFormElement>;

export type LoginFn = (
  email: LoginFormValues['email'],
  password: LoginFormValues['password'],
  rememberMe: LoginFormValues['rememberMe'],
) => Promise<LoginResponse>;

export type LoginSuccessHandler = (target: string) => void;

export interface LoginRedirectState {
  isRedirecting: boolean;
  target: string | null;
}

interface UseLoginFormOptions {
  onLogin?: LoginFn;
  onSuccess?: LoginSuccessHandler;
  redirectTarget?: string;
  /** The address the form opens with. */
  initialEmail?: string;
  /**
   * Whether the journey watches this screen: the page says so once its session check finds a visitor who is not
   * signed in. A signed-in member only passes through the screen on the way to the arrival screen.
   */
  watchJourney?: boolean;
}

export interface UseLoginFormResult {
  values: LoginFormValues;
  fieldErrors: LoginFieldErrors;
  uiError: LoginUiErrorState | null;
  isSubmitting: boolean;
  redirectState: LoginRedirectState;
  isLocked: boolean;
  isThrottled: boolean;
  isSubmitDisabled: boolean;
  /** The seconds left of a lock or a wait, counting down (0 when none). */
  cooldownSeconds: number;
  lastInvalidField: LoginInvalidField | null;
  invalidSubmitCount: number;
  setEmail: (value: string) => void;
  setPassword: (value: string) => void;
  setRememberMe: (value: boolean) => void;
  handleSubmit: (event?: LoginFormSubmitEvent) => void;
}

export function useLoginForm({
  onLogin = authApi.login,
  onSuccess,
  redirectTarget = AUTH_ARRIVAL_PATH,
  initialEmail = '',
  watchJourney = false,
}: UseLoginFormOptions = {}): UseLoginFormResult {
  const [values, setValues] = useState<LoginFormValues>({
    ...INITIAL_LOGIN_FORM_VALUES,
    email: initialEmail,
  });
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const [uiError, setUiError] = useState<LoginUiErrorState | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [redirectState, setRedirectState] = useState<LoginRedirectState>({
    isRedirecting: false,
    target: null,
  });
  const [lockedEmail, setLockedEmail] = useState('');
  const [lastInvalidField, setLastInvalidField] = useState<LoginInvalidField | null>(null);
  const [invalidSubmitCount, setInvalidSubmitCount] = useState(0);
  // Whether a login went to the service: leaving after one is not leaving before the submit (D-PO7).
  const submittedRef = useRef(false);
  const {
    countdown: cooldownSeconds,
    isActive: isCooldownActive,
    start: startCooldown,
    stop: stopCooldown,
  } = useAuthCountdown(LOGIN_LOCKOUT_SECONDS);

  const isLocked = uiError?.status === 'locked' && isCooldownActive && values.email === lockedEmail;
  const isThrottled =
    (uiError?.status === 'throttled' || uiError?.status === 'capacity') && isCooldownActive;
  const isSubmitDisabled = isSubmitting || redirectState.isRedirecting || isLocked || isThrottled;
  // A lock or a network limit says the login is held, which stops being true when its time ends. The capacity
  // sentence ('잠시 후 다시') holds no time, so it stays until the next try or edit.
  const waitEnded =
    !isCooldownActive &&
    ((uiError?.status === 'locked' && Boolean(uiError.remainingSeconds)) ||
      (uiError?.status === 'throttled' && Boolean(uiError.retryAfterSeconds)));
  const shownUiError = waitEnded ? null : uiError;

  const clearInteractionError = useCallback(() => {
    setUiError(null);
    setLockedEmail('');
    stopCooldown();
  }, [stopCooldown]);

  const setEmail = useCallback(
    (email: string) => {
      setValues((current) => ({ ...current, email }));
      setFieldErrors((current) => ({ ...current, email: undefined }));
      // The account lock is the typed email's; the network limit and the capacity wait hold any email.
      if (!isThrottled) clearInteractionError();
    },
    [clearInteractionError, isThrottled],
  );

  const setPassword = useCallback(
    (password: string) => {
      setValues((current) => ({ ...current, password }));
      setFieldErrors((current) => ({ ...current, password: undefined }));
      // Another password does not shorten a lock or a wait.
      if (!isLocked && !isThrottled) clearInteractionError();
    },
    [clearInteractionError, isLocked, isThrottled],
  );

  const setRememberMe = useCallback((rememberMe: boolean) => {
    setValues((current) => ({ ...current, rememberMe }));
  }, []);

  useEffect(() => {
    if (!watchJourney) return undefined;
    return watchJourneyScreen({
      entered: () => 'login_entered',
      left: () => (submittedRef.current ? null : 'login_left'),
    });
  }, [watchJourney]);

  const submit = useCallback(async () => {
    if (isSubmitDisabled) return;

    const nextFieldErrors = validateLoginForm(values);
    setFieldErrors(nextFieldErrors);
    setUiError(null);

    if (hasLoginFieldErrors(nextFieldErrors)) {
      setLastInvalidField(nextFieldErrors.email ? 'email' : 'password');
      setInvalidSubmitCount((count) => count + 1);
      return;
    }

    setLastInvalidField(null);
    setIsSubmitting(true);
    submittedRef.current = true;
    try {
      const response = await withActionSpan(
        'auth.login.submit',
        () => onLogin(values.email, values.password, values.rememberMe),
        (answer) => (answer.success ? 'success' : 'rejected'),
      );
      if (response.success) {
        stopCooldown();
        // A suspended or banned member goes to the target only when it is open to them, to the restriction's page
        // otherwise (AU-R164). A session that waits for reconsent goes to the reconsent screen first, which comes back
        // to the target afterwards (AU-R156).
        const target = response.restriction
          ? restrictedTargetFor(redirectTarget)
          : response.reconsentRequired
            ? reconsentPathFor(redirectTarget)
            : redirectTarget;
        setRedirectState({ isRedirecting: true, target });
        onSuccess?.(target);
        return;
      }

      const nextUiError = mapLoginResponseToErrorState(response, values.email);
      setUiError(nextUiError);

      if (nextUiError?.status === 'locked' && nextUiError.remainingSeconds) {
        setLockedEmail(values.email);
        startCooldown(nextUiError.remainingSeconds);
      } else if (
        (nextUiError?.status === 'throttled' || nextUiError?.status === 'capacity') &&
        nextUiError.retryAfterSeconds
      ) {
        startCooldown(nextUiError.retryAfterSeconds);
      }
    } catch {
      setUiError(mapLoginThrownErrorToErrorState());
    } finally {
      setIsSubmitting(false);
    }
  }, [isSubmitDisabled, onLogin, onSuccess, redirectTarget, startCooldown, stopCooldown, values]);

  const handleSubmit = useCallback(
    (event?: LoginFormSubmitEvent) => {
      event?.preventDefault();
      void submit();
    },
    [submit],
  );

  return useMemo(
    () => ({
      values,
      fieldErrors,
      uiError: shownUiError,
      isSubmitting,
      redirectState,
      isLocked,
      isThrottled,
      isSubmitDisabled,
      cooldownSeconds,
      lastInvalidField,
      invalidSubmitCount,
      setEmail,
      setPassword,
      setRememberMe,
      handleSubmit,
    }),
    [
      values,
      fieldErrors,
      shownUiError,
      isSubmitting,
      redirectState,
      isLocked,
      isThrottled,
      isSubmitDisabled,
      cooldownSeconds,
      lastInvalidField,
      invalidSubmitCount,
      setEmail,
      setPassword,
      setRememberMe,
      handleSubmit,
    ],
  );
}
