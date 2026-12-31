'use client';

import {
  AUTH_VERIFICATION_CODE_INVALID_CODE,
  RESET_PASSWORD_VERIFICATION_CODE_TTL_SECONDS,
} from '@repo/account-contract';
import { useState } from 'react';
import { accountApi } from '@/auth/api';
import { useAuthSession, useEmailCode, useFocusRequests, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { sayDone } from '@/done/doneNotice';
import { usePageRead } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import {
  asksRecoveryEmailConsent,
  recoveryEmailAddressError,
  recoveryEmailAddressRefusal,
  recoveryEmailCopy,
  RecoveryEmailScreen,
  type RecoveryEmailView,
} from '@/screens/settings';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import { recoveryEmailKeep } from './keptReads';

type Saved = { email: string; replaced: boolean };

// The recovery address's controller (/settings/recovery-email). The page reads the address kept now first. A first
// address needs the consent, checked before a code is asked for; a change does not ask it again, and when the address
// being changed was deleted meanwhile (another device) the page is back at the first form with the typed address: the
// service asks for the consent, or refuses the code the delete took with it and the page reads that no address is kept.
// The shared code hook asks for and checks the code; the right one keeps the address, and an address another account
// keeps goes back to its field. The code lives as long as the password reset's (AU-R161). The typed address and the code
// stay in this page's state and the request bodies. A request stopped by the missing consent takes the focus to its box,
// and a delete that failed to the result.
export default function RecoveryEmailPageClient() {
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: accountPaths.recoveryEmail });
  const sendAway = useSendAway(accountPaths.recoveryEmail);
  const {
    state: kept,
    retry,
    change: changeKept,
  } = usePageRead(accountApi.readRecoveryEmail, {
    keep: recoveryEmailKeep,
    when: page.signedIn,
    onRefused: sendAway,
  });
  const unreadCount = useUnreadNotifications(page.signedIn);
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [consentMissing, setConsentMissing] = useState<boolean | 'deleted'>(false);
  const [changing, setChanging] = useState(false);
  const [saved, setSaved] = useState(false);
  const [deletion, setDeletion] = useState<'idle' | 'asking' | 'deleting' | 'failed' | 'done'>(
    'idle',
  );
  const consentFocus = useFocusRequests<'consent'>();
  const deleteFocus = useFocusRequests<'result'>();

  const code = useEmailCode<Saved>({
    email,
    checkAddress: recoveryEmailAddressError,
    lifetimeSeconds: RESET_PASSWORD_VERIFICATION_CODE_TTL_SECONDS,
    request: async (address) => {
      const answer = await accountApi.sendRecoveryEmailCode(address, !changing);
      if (answer.ok) return { success: true };
      if (asksRecoveryEmailConsent(answer.code)) startAgain(address);
      else sendAway(answer);
      return {
        success: false,
        retryAfterSeconds: answer.retryAfterSeconds,
        emailError: recoveryEmailAddressRefusal(answer.code),
      };
    },
    verify: async (address, typed) => {
      const answer = await accountApi.saveRecoveryEmail(address, typed);
      if (answer.ok) return { success: true, answer: answer.data };
      const deleted =
        asksRecoveryEmailConsent(answer.code) ||
        (changing &&
          answer.code === AUTH_VERIFICATION_CODE_INVALID_CODE &&
          (await isNoneKeptNow()));
      if (deleted) startAgain(address);
      else sendAway(answer);
      return {
        success: false,
        code: answer.code,
        retryAfterSeconds: answer.retryAfterSeconds,
        emailError: recoveryEmailAddressRefusal(answer.code),
      };
    },
    onVerified: (_address, answer) => {
      if (!answer) return;
      clearForm();
      changeKept(() => ({ status: 'REGISTERED', email: answer.email }));
      setSaved(true);
      sayDone(
        answer.replaced
          ? recoveryEmailCopy.registered.replaced
          : recoveryEmailCopy.registered.saved,
      );
    },
  });

  /** Empties the form and drops the code with any answer still on its way. */
  function clearForm() {
    code.reset();
    setChanging(false);
    setEmail('');
    setConsent(false);
    setConsentMissing(false);
    setSaved(false);
    setDeletion('idle');
  }

  /** No address is kept: the form for a first one. */
  function startOver() {
    clearForm();
    changeKept(() => ({ status: 'NONE' }));
  }

  /** A delete elsewhere takes the code of a change with it, and the service then says that the code is wrong. */
  async function isNoneKeptNow() {
    const now = await accountApi.readRecoveryEmail().catch(() => null);
    return now?.ok === true && now.data.status === 'NONE';
  }

  /** Nothing was kept without the consent: the typed address stays, and a change says that its old one is gone. */
  function startAgain(address: string) {
    startOver();
    setEmail(address);
    askConsent(changing ? 'deleted' : true);
  }

  function askConsent(missing: true | 'deleted' = true) {
    setConsentMissing(missing);
    consentFocus.askFocus('consent');
  }

  function handleRequestCode() {
    if (deletion === 'done') setDeletion('idle');
    if (code.state.phase === 'request' && !changing && !consent) {
      askConsent();
      return;
    }
    code.requestCode();
  }

  async function handleDelete() {
    setDeletion('deleting');
    const answer = await accountApi.deleteRecoveryEmail().catch(() => null);
    if (answer?.ok) {
      startOver();
      setDeletion('done');
      sayDone(recoveryEmailCopy.deleted);
    } else if (!answer || !sendAway(answer)) {
      setDeletion('failed');
      deleteFocus.askFocus('result');
    }
  }

  function view(): RecoveryEmailView {
    if (kept.status !== 'ready') return { step: 'load', phase: kept.status };
    const address = kept.value.status === 'REGISTERED' ? kept.value.email : undefined;
    if (address !== undefined && !changing) {
      return {
        step: 'registered',
        address,
        saved,
        confirmDelete: deletion === 'asking' || deletion === 'deleting',
        deleting: deletion === 'deleting',
        deleteFailed: deletion === 'failed',
        focus: deletion === 'failed' ? deleteFocus.focus : null,
      };
    }
    if (code.state.phase === 'code') return { step: 'code', code: code.state, replacing: changing };
    const deleted = deletion === 'done';
    return {
      step: 'request',
      // After a delete the focus stays on the page's title; what the code step asked for last is over.
      code: deleted ? { ...code.state, focus: null } : code.state,
      email,
      consent,
      replacing: address,
      consentMissing,
      focus: consentMissing ? consentFocus.focus : null,
      deleted,
    };
  }

  return (
    <GatedPage page={page}>
      <RecoveryEmailScreen
        view={view()}
        unreadCount={unreadCount}
        onEmailChange={(value) => {
          setEmail(value);
          code.editEmail();
        }}
        onConsentChange={(checked) => {
          setConsent(checked);
          setConsentMissing(false);
        }}
        onRequestCode={handleRequestCode}
        onVerifyCode={code.verifyCode}
        onCodeChange={code.changeCode}
        onReenterEmail={code.reenterEmail}
        onChangeAddress={() => {
          clearForm();
          setChanging(true);
          code.reenterEmail();
        }}
        onCancelChange={clearForm}
        onDelete={() => setDeletion('asking')}
        onConfirmDelete={() => void handleDelete()}
        onCancelDelete={() => setDeletion('idle')}
        onRetry={retry}
      />
    </GatedPage>
  );
}
