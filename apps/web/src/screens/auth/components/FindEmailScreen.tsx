'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { inlineLink, tallPrimaryButton, tallQuietButton } from '@/screens/ui/controls';
import { type AuthPalette } from '@/screens/ui/form';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import type { EmailCodeState } from '@/screens/ui/model/emailCode';
import { findEmailCopy } from '../model/findEmailCopy';
import { flowMoveCopy } from '../model/frameCopy';
import { AuthQuestion, questionStack } from './AuthQuestion';
import { AuthSplitFrame } from './AuthSplitFrame';
import {
  CodeQuestion,
  EmailRequestForm,
  useCodeQuestionSide,
  type EmailCodeHandlers,
} from './EmailCodeForms';
import { fetchLetter, LoginEmailLetter } from './LoginEmailLetter';
import { SessionNotice } from './SessionNotice';

export type FindEmailScreenProps = {
  email: string;
  onEmailChange: (value: string) => void;
  code: EmailCodeState;
  /** The login address the right code showed. */
  found: string | null;
  /** Runs as the page leaves for the login by '로그인하기'. */
  onToLogin: () => void;
  redirecting?: boolean;
  /** The server's first HTML, before the page's script listens. */
  preparing?: boolean;
  /** The mail help drawn open (stories). */
  helpOpen?: boolean;
  palette?: AuthPalette;
} & EmailCodeHandlers;

// The email finding (/find-email, signed out, frame H as the login), the same questions as the password reset (Owner
// 2026-12-21): the recovery address, the code asked for it, then the login address on the screen with the way to log
// in. Asking for a code answers the same for any address (AU-R160): an address that is no member's recovery address gets
// no mail, and the mail help says so of any address. No line says the login address is the school webmail. A member
// without a recovery address goes to the FAQ.
export function FindEmailScreen({
  found,
  onToLogin,
  palette = 'auto',
  ...steps
}: FindEmailScreenProps) {
  return (
    <AuthSplitFrame finished={found !== null} step={steps.code.phase} palette={palette}>
      {found === null ? (
        <CodeSteps {...steps} />
      ) : (
        <FoundStep loginEmail={found} onToLogin={onToLogin} />
      )}
    </AuthSplitFrame>
  );
}

function CodeSteps({
  email,
  onEmailChange,
  code,
  redirecting = false,
  preparing = false,
  helpOpen,
  ...handlers
}: Omit<FindEmailScreenProps, 'found' | 'onToLogin' | 'palette'>) {
  const copy = findEmailCopy;
  const entering = code.phase === 'code';
  const from = useCodeQuestionSide(entering, false);
  useEffect(() => {
    if (entering) fetchLetter();
  }, [entering]);
  if (entering) {
    return (
      <CodeQuestion
        {...handlers}
        code={code}
        from={from}
        locked={redirecting}
        help={{
          accountLine: copy.helpUnregistered,
          links: [{ href: '/support/faq', label: copy.noRecovery.faq }],
        }}
        helpOpen={helpOpen}
      />
    );
  }
  return (
    <AuthQuestion
      title={copy.title}
      from={from}
      back={{ label: flowMoveCopy.toLogin, href: '/login' }}
    >
      <SessionNotice redirecting={redirecting} />
      <EmailRequestForm
        code={code}
        email={email}
        onEmailChange={onEmailChange}
        onRequestCode={handlers.onRequestCode}
        preparing={preparing}
        locked={redirecting}
        field={{ label: copy.label, placeholder: copy.placeholder }}
        hint={
          <>
            {copy.noRecovery.before}
            <Link href="/support/faq" className={inlineLink}>
              {copy.noRecovery.faq}
            </Link>
            {copy.noRecovery.after}
          </>
        }
      />
    </AuthQuestion>
  );
}

// The form is gone with the code, so the member arrives at the title, as at every step of the password reset. The address
// stands on a letter, which is this screen's picture: below lg no band stands over it (Owner 2026-12-29).
function FoundStep({ loginEmail, onToLogin }: { loginEmail: string; onToLogin: () => void }) {
  const copy = findEmailCopy.found;
  const titleRef = useArrivalTitle(true);
  return (
    <AuthQuestion titleRef={titleRef} title={copy.title} from="next" room="end">
      <div className={`${questionStack} @container md:gap-9 md:pt-6 md:airy:gap-9 md:airy:pt-3`}>
        <div className="flex flex-1 items-center justify-center md:flex-none">
          <LoginEmailLetter loginEmail={loginEmail} />
        </div>
        <div data-notice-over="" className="grid grid-cols-2 gap-2 cramped:grid-cols-1">
          <Link href="/password-reset" className={`${tallQuietButton} whitespace-nowrap`}>
            {copy.reset}
          </Link>
          <Link href="/login" onNavigate={onToLogin} className={tallPrimaryButton}>
            {copy.login}
          </Link>
        </div>
      </div>
    </AuthQuestion>
  );
}
