'use client';

import {
  CHANGE_PASSWORD_VERIFICATION_CODE_TTL_SECONDS,
  validatePasswordStructure,
} from '@repo/account-contract';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { accountApi } from '@/auth/api';
import type { AccountResult } from '@/auth/api/account-result';
import type { AuthCodeRequestResult } from '@/auth/api/auth-api.types';
import {
  useAuthSession,
  useEmailCode,
  useFocusRequests,
  useSignedInPage,
  useSubmitWait,
} from '@/auth/hooks';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { watchJourneyScreen } from '@/observability/journey/journey-signal.client';
import { withActionSpan } from '@/observability/sentry/action-span';
import { validatePasswordConfirm } from '@/screens/ui/model/passwordConfirm';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import {
  PasswordChangeScreen,
  mapPasswordChangeRefusal,
  maskAccountEmail,
  passwordChangeCopy,
  type PasswordChangeFailure,
  type PasswordChangeField,
  type PasswordChangeFocusTarget,
  type PasswordChangeMode,
  type PasswordChangeSubmitState,
} from '@/screens/account/password';
import {
  loginPathFor,
  reconsentPathFor,
  RESTRICTED_PATH,
  type SubmitFailure,
} from '@/screens/auth';
import { SessionRecoveryScreen } from '@/screens/auth/session-recovery';

const PATH = accountPaths.password;
const emptyValues: Record<PasswordChangeField, string> = {
  currentPassword: '',
  password: '',
  passwordConfirm: '',
};
const noAddressCheck = () => '';

// The password change's controller (/account/password). The signed-in page gate decides the screen. The fields are
// checked here first (the current one entered, the new one against the policy, the two new ones equal); the service's
// refusal then says where to look (src/screens/account/model/passwordChange.ts). A member who does not know the current
// password proves the change with a code mailed to the account's own address: the shared code hook asks for and
// checks it through the BFF, which keeps the change grant in its cookie, and the new password follows. A proof that is
// gone by then starts again at the code. The change keeps this device signed in and ends the others; the fields empty
// afterwards and the screen is back at the current password.
export default function AccountPasswordPageClient() {
  const router = useRouter();
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: PATH });
  const unreadCount = useUnreadNotifications(page.signedIn);
  const [mode, setMode] = useState<PasswordChangeMode>('current');
  const [verified, setVerified] = useState(false);
  const [restarted, setRestarted] = useState(false);
  const [values, setValues] = useState(emptyValues);
  const [errors, setErrors] = useState<Partial<Record<PasswordChangeField, string>>>({});
  const [submit, setSubmit] = useState<PasswordChangeSubmitState>('idle');
  const [failure, setFailure] = useState<SubmitFailure | null>(null);
  const [reauthenticate, setReauthenticate] = useState(false);
  const wait = useSubmitWait();
  const { focus, askFocus } = useFocusRequests<PasswordChangeFocusTarget>();
  const email = session.user?.email ?? '';
  // Whether a change went to the service: leaving after one is not leaving before the submit (D-PO7).
  const submittedRef = useRef(false);

  // The refusals that send the member to another page: the session owes reconsent, or the account was suspended or
  // banned.
  const sentAway = (
    failed: PasswordChangeFailure,
  ): failed is { readonly kind: 'reconsent' } | { readonly kind: 'restricted' } => {
    if (failed.kind === 'reconsent') router.replace(reconsentPathFor(PATH) as Route);
    else if (failed.kind === 'restricted') router.replace(RESTRICTED_PATH as Route);
    else return false;
    return true;
  };

  // A refusal of the code step that is not the code's own: the session ended or the member is sent away.
  const leftTheStep = (refusal: Exclude<AccountResult<null>, { ok: true }>): boolean => {
    const mapped = mapPasswordChangeRefusal(refusal);
    if (sentAway(mapped)) return true;
    if (mapped.kind === 'reauthenticate') {
      setReauthenticate(true);
      askFocus('reauthenticate');
      return true;
    }
    return false;
  };

  const code = useEmailCode({
    email: maskAccountEmail(email),
    checkAddress: noAddressCheck,
    lifetimeSeconds: CHANGE_PASSWORD_VERIFICATION_CODE_TTL_SECONDS,
    request: async (): Promise<AuthCodeRequestResult> => {
      setRestarted(false);
      const answer = await accountApi.sendChangePasswordCode();
      if (answer.ok) return { success: true };
      leftTheStep(answer);
      return { success: false, retryAfterSeconds: answer.retryAfterSeconds };
    },
    verify: async (_address, typed) => {
      const answer = await accountApi.verifyChangePasswordCode(typed);
      if (answer.ok) return { success: true };
      leftTheStep(answer);
      return { success: false, code: answer.code, retryAfterSeconds: answer.retryAfterSeconds };
    },
    onVerified: () => {
      setVerified(true);
      askFocus('password');
    },
  });

  // The journey counts a member the session check said signed in, while the change screen shows.
  useEffect(() => {
    if (!page.signedIn) return;
    return watchJourneyScreen({
      entered: () => 'password_change_entered',
      left: () => (submittedRef.current ? null : 'password_change_left'),
    });
  }, [page.signedIn]);

  const send = async (): Promise<PasswordChangeFailure | null> => {
    submittedRef.current = true;
    try {
      const answer = await withActionSpan(
        'auth.password_change.submit',
        () =>
          mode === 'email'
            ? accountApi.changePasswordWithEmailCode(values.password)
            : accountApi.changePassword(values.currentPassword, values.password),
        (reply) => (reply.ok ? 'success' : 'rejected'),
      );
      return answer.ok ? null : mapPasswordChangeRefusal(answer);
    } catch {
      return { kind: 'network' };
    }
  };

  // Which way the change is proven; what was typed and said for the other way goes.
  const switchTo = (next: PasswordChangeMode) => {
    setMode(next);
    setValues(emptyValues);
    setErrors({});
    setFailure(null);
    setReauthenticate(false);
    setVerified(false);
    setRestarted(false);
    if (submit === 'changed') setSubmit('idle');
    code.reset();
    askFocus(next === 'email' ? 'request' : 'currentPassword');
  };

  async function handleSubmit() {
    if (submit === 'pending') return;
    const byEmail = mode === 'email';
    const next = {
      currentPassword: byEmail || values.currentPassword ? '' : passwordChangeCopy.currentEmpty,
      password: validatePasswordStructure(values.password, email),
      passwordConfirm: validatePasswordConfirm(values.password, values.passwordConfirm),
    };
    setErrors({
      currentPassword: next.currentPassword || undefined,
      password: next.password || undefined,
      passwordConfirm: next.passwordConfirm || undefined,
    });
    setFailure(null);
    const first = (['currentPassword', 'password', 'passwordConfirm'] as const).find(
      (field) => next[field],
    );
    if (first) {
      setSubmit('idle');
      askFocus(first);
      return;
    }

    setSubmit('pending');
    // The answer sets the login cookie from the new session, so a session check still running must not renew or clear
    // the cookies after it.
    session.cancel();
    const failed = await send();
    if (!failed) {
      setValues(emptyValues);
      setMode('current');
      setVerified(false);
      code.reset();
      setSubmit('changed');
      askFocus('changed');
      return;
    }
    setSubmit('idle');
    if (sentAway(failed)) return;
    if (failed.kind === 'reauthenticate') {
      setReauthenticate(true);
      askFocus('reauthenticate');
    } else if (failed.kind === 'restart') {
      setValues(emptyValues);
      setVerified(false);
      setRestarted(true);
      code.reset();
      askFocus('restarted');
    } else if (failed.kind === 'current-invalid') {
      setErrors({ currentPassword: passwordChangeCopy.currentInvalid });
      askFocus('currentPassword');
    } else if (failed.kind === 'refused') {
      setErrors({ password: failed.newPassword });
      askFocus('password');
    } else {
      setFailure(failed);
      wait.start(failed);
      askFocus('result');
    }
  }

  if (page.view === 'none') return null;
  if (page.view === 'recovery') {
    return <SessionRecoveryScreen check={page.recovery} onRetry={page.retry} />;
  }
  return (
    <PasswordChangeScreen
      email={email}
      mode={mode}
      emailStep={{ address: maskAccountEmail(email), code: code.state, verified, restarted }}
      values={values}
      errors={errors}
      result={wait.resultOf(failure)}
      submit={submit}
      reauthenticate={reauthenticate ? { loginHref: loginPathFor(PATH) } : null}
      focus={focus}
      onChange={(field, value) => {
        setValues((current) => ({ ...current, [field]: value }));
        setErrors((current) => ({ ...current, [field]: undefined }));
        setFailure(null);
        if (submit === 'changed') setSubmit('idle');
      }}
      onSubmit={() => void handleSubmit()}
      onUseEmail={() => switchTo('email')}
      onUseCurrent={() => switchTo('current')}
      onRequestCode={code.requestCode}
      onVerifyCode={code.verifyCode}
      onCodeChange={code.changeCode}
      unreadCount={unreadCount}
    />
  );
}
