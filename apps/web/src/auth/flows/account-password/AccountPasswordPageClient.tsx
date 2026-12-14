'use client';

import { validatePasswordStructure } from '@repo/account-contract';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { accountApi, authApi } from '@/auth/api';
import {
  leaveFor,
  useAuthSession,
  useFocusRequests,
  useSignedInPage,
  useSubmitWait,
} from '@/auth/hooks';
import { watchJourneyScreen } from '@/observability/journey/journey-signal.client';
import { withActionSpan } from '@/observability/sentry/action-span';
import { validatePasswordConfirm } from '@/screens/ui/model/passwordConfirm';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import {
  PasswordChangeScreen,
  mapPasswordChangeRefusal,
  passwordChangeCopy,
  type PasswordChangeFailure,
  type PasswordChangeField,
  type PasswordChangeFocusTarget,
  type PasswordChangeSubmitState,
  type PasswordForgotState,
} from '@/screens/account/password';
import { loginPathFor, reconsentPathFor, type SubmitFailure } from '@/screens/auth';
import { SessionRecoveryScreen } from '@/screens/auth/session-recovery';

const PATH = accountPaths.password;
const emptyValues: Record<PasswordChangeField, string> = {
  currentPassword: '',
  password: '',
  passwordConfirm: '',
};
const PASSWORD_RESET_PATH = '/password-reset';

// The password change's controller (/account/password). The signed-in page gate decides the screen. The fields are
// checked here first (the current one entered, the new one against the policy, the two new ones equal); the service's
// refusal then says where to look (src/screens/account/model/passwordChange.ts). The change keeps this device signed in
// and ends the others; the fields empty afterwards. The way for a member who does not know the current password logs
// out and opens the reset with a full load, cutting a session check still running first.
export default function AccountPasswordPageClient() {
  const router = useRouter();
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: PATH });
  const [values, setValues] = useState(emptyValues);
  const [errors, setErrors] = useState<Partial<Record<PasswordChangeField, string>>>({});
  const [submit, setSubmit] = useState<PasswordChangeSubmitState>('idle');
  const [failure, setFailure] = useState<SubmitFailure | null>(null);
  const [reauthenticate, setReauthenticate] = useState(false);
  const [forgot, setForgot] = useState<PasswordForgotState>('idle');
  const wait = useSubmitWait();
  const { focus, askFocus } = useFocusRequests<PasswordChangeFocusTarget>();
  const email = session.user?.email ?? '';
  // Whether a change went to the service: leaving after one is not leaving before the submit (D-PO7).
  const submittedRef = useRef(false);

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
        () => accountApi.changePassword(values.currentPassword, values.password),
        (reply) => (reply.ok ? 'success' : 'rejected'),
      );
      return answer.ok ? null : mapPasswordChangeRefusal(answer);
    } catch {
      return { kind: 'network' };
    }
  };

  async function handleSubmit() {
    if (submit === 'pending') return;
    const next = {
      currentPassword: values.currentPassword ? '' : passwordChangeCopy.currentEmpty,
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
      setSubmit('changed');
      askFocus('changed');
      return;
    }
    setSubmit('idle');
    if (failed.kind === 'reconsent') {
      router.replace(reconsentPathFor(PATH) as Route);
    } else if (failed.kind === 'reauthenticate') {
      setReauthenticate(true);
      askFocus('reauthenticate');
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

  async function handleForgot() {
    setForgot('pending');
    session.cancel();
    const loggedOut = await authApi.logout().then(
      ({ success }) => success,
      () => false,
    );
    if (loggedOut) leaveFor(PASSWORD_RESET_PATH);
    else setForgot('failed');
  }

  if (page.view === 'none') return null;
  if (page.view === 'recovery') {
    return <SessionRecoveryScreen check={page.recovery} onRetry={page.retry} />;
  }
  return (
    <PasswordChangeScreen
      email={email}
      values={values}
      errors={errors}
      result={wait.resultOf(failure)}
      submit={submit}
      reauthenticate={reauthenticate ? { loginHref: loginPathFor(PATH) } : null}
      forgot={forgot}
      focus={focus}
      onChange={(field, value) => {
        setValues((current) => ({ ...current, [field]: value }));
        setErrors((current) => ({ ...current, [field]: undefined }));
        setFailure(null);
        if (submit === 'changed') setSubmit('idle');
      }}
      onSubmit={() => void handleSubmit()}
      onForgot={() => void handleForgot()}
    />
  );
}
