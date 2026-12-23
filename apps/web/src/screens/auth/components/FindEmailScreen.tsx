'use client';

import Link from 'next/link';
import { primaryButton, secondaryButton } from '@/screens/ui/controls';
import { type AuthPalette } from '@/screens/ui/form';
import { AuthValue } from '@/screens/ui/form/AuthValue';
import { EmailCodeForm } from '@/screens/ui/form/EmailCodeForm';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import { FormColumn, formStack } from '@/screens/ui/frame';
import type { EmailCodeState } from '@/screens/ui/model/emailCode';
import { findEmailCopy } from '../model/findEmailCopy';
import { AuthSplitFrame } from './AuthSplitFrame';
import { DeliveryHelp, EmailRequestForm, type EmailCodeHandlers } from './EmailCodeForms';
import { SessionNotice } from './SessionNotice';
import { textLink } from './textLink';

export type FindEmailScreenProps = {
  email: string;
  onEmailChange: (value: string) => void;
  code: EmailCodeState;
  /** The login address the right code showed. */
  found: string | null;
  sessionUnavailable?: boolean;
  redirecting?: boolean;
  /** The server's first HTML, before the page's script listens. */
  preparing?: boolean;
  /** The mail help drawn open (stories). */
  helpOpen?: boolean;
  palette?: AuthPalette;
} & EmailCodeHandlers;

// The email finding (/find-email, signed out, frame H as the login), the same steps as the password reset (Owner
// 2026-12-21): the recovery address and '인증 코드 받기', the code asked for it, then the login address on the screen
// with the way to log in. Asking for a code answers the same for any address (AU-R160): an address that is no member's
// recovery address gets no mail, and the mail help says so of any address. No line says the login address is the
// school webmail. A member without a recovery address goes to the FAQ.
export function FindEmailScreen({ found, palette = 'auto', ...steps }: FindEmailScreenProps) {
  return (
    <AuthSplitFrame notice palette={palette}>
      {found === null ? <CodeSteps {...steps} /> : <FoundStep loginEmail={found} />}
    </AuthSplitFrame>
  );
}

function CodeSteps({
  email,
  onEmailChange,
  code,
  sessionUnavailable = false,
  redirecting = false,
  preparing = false,
  helpOpen,
  onRequestCode,
  onVerifyCode,
  onCodeChange,
  onReenterEmail,
}: Omit<FindEmailScreenProps, 'found' | 'palette'>) {
  const copy = findEmailCopy;
  const entering = code.phase === 'code';
  return (
    <FormColumn
      title={entering ? copy.codeTitle : copy.title}
      description={entering ? copy.codeDescription : copy.description}
      secondary={
        entering ? (
          <DeliveryHelp
            accountLine={copy.helpUnregistered}
            onReenterEmail={onReenterEmail}
            open={helpOpen}
          />
        ) : (
          <Link href="/login" className={`${textLink} self-center`}>
            {copy.backToLogin}
          </Link>
        )
      }
      invite={
        <div className="flex flex-col items-center gap-2">
          <p className="text-fg-muted">{copy.noRecovery}</p>
          <Link href="/support/faq" className={`${secondaryButton} w-full`}>
            {copy.faq}
          </Link>
        </div>
      }
    >
      <SessionNotice unavailable={sessionUnavailable} redirecting={redirecting} />
      {entering ? (
        <EmailCodeForm
          code={code}
          addressLabel={copy.requestedAddress}
          locked={redirecting}
          onRequestCode={onRequestCode}
          onVerifyCode={onVerifyCode}
          onCodeChange={onCodeChange}
        />
      ) : (
        <EmailRequestForm
          code={code}
          email={email}
          onEmailChange={onEmailChange}
          onRequestCode={onRequestCode}
          preparing={preparing}
          locked={redirecting}
          field={{ label: copy.label, placeholder: copy.placeholder }}
        />
      )}
    </FormColumn>
  );
}

// The form is gone with the code, so the member arrives at the title, as at every step of the password reset.
function FoundStep({ loginEmail }: { loginEmail: string }) {
  const copy = findEmailCopy.found;
  const titleRef = useArrivalTitle(true);
  return (
    <FormColumn
      titleRef={titleRef}
      title={copy.title}
      description={copy.description}
      invite={
        <div className="flex flex-col items-center gap-2">
          <p className="text-fg-muted">{copy.reset}</p>
          <Link href="/password-reset" className={`${secondaryButton} w-full`}>
            {copy.resetLink}
          </Link>
        </div>
      }
    >
      <div className={formStack}>
        <AuthValue label={copy.label} value={loginEmail} />
        <Link href="/login" className={`${primaryButton} w-full`}>
          {copy.login}
        </Link>
      </div>
    </FormColumn>
  );
}
