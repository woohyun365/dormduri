import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PasswordChangeScreen } from '@/screens/account/password';
import { EmailRequestForm, CodeQuestion } from '@/screens/auth/components/EmailCodeForms';
import { NewPasswordStep } from '@/screens/auth/components/passwordReset/NewPasswordStep';
import { ReconsentScreen } from '@/screens/auth/components/reconsent/ReconsentScreen';
import { SignupSchoolStep } from '@/screens/auth/components/signup/SignupSchoolStep';
import { RecoveryEmailScreen } from '@/screens/settings/components/RecoveryEmailScreen';
import { EmailCodeForm } from '@/screens/ui/form/EmailCodeForm';
import { initialEmailCodeState, type EmailCodeState } from '@/screens/ui/model/emailCode';

const none = vi.fn();
const waiting = { kind: 'throttled', waitSeconds: 1 } as const;
const toResult = { target: 'result', id: 1 } as const;
const typed = { password: 'sample-pass-1', passwordConfirm: 'sample-pass-1' };
const code = (
  phase: EmailCodeState['phase'],
  notice: EmailCodeState['notice'],
): EmailCodeState => ({
  ...initialEmailCodeState,
  phase,
  requestedEmail: 'student@kangwon.ac.kr',
  codeSecondsLeft: 540,
  notice,
  focus: { target: 'notice', id: 1 },
});
const codeHandlers = { onRequestCode: none, onVerifyCode: none, onCodeChange: none };

/** Each form whose limit ends by itself, with its words shown (`limited`) and gone. */
const forms: readonly [string, (limited: boolean) => ReactElement][] = [
  [
    'the password change',
    (limited) => (
      <PasswordChangeScreen
        email="student@kangwon.ac.kr"
        mode="current"
        emailStep={{
          address: '',
          code: initialEmailCodeState,
          verified: false,
          restarted: false,
        }}
        values={{ currentPassword: 'sample-pass-0', ...typed }}
        errors={{}}
        result={limited ? waiting : null}
        submit="idle"
        reauthenticate={null}
        focus={toResult}
        onChange={none}
        onSubmit={none}
        onUseEmail={none}
        onUseCurrent={none}
        {...codeHandlers}
      />
    ),
  ],
  [
    'the code asked for to change the password',
    (limited) => (
      <PasswordChangeScreen
        email="student@kangwon.ac.kr"
        mode="email"
        emailStep={{
          address: 'student@kangwon.ac.kr',
          code: code('request', limited ? 'request-wait' : null),
          verified: false,
          restarted: false,
        }}
        values={{ currentPassword: '', password: '', passwordConfirm: '' }}
        errors={{}}
        result={null}
        submit="idle"
        reauthenticate={null}
        focus={null}
        onChange={none}
        onSubmit={none}
        onUseEmail={none}
        onUseCurrent={none}
        {...codeHandlers}
      />
    ),
  ],
  [
    'the password reset',
    (limited) => (
      <NewPasswordStep
        email="student@kangwon.ac.kr"
        values={typed}
        errors={{}}
        result={limited ? waiting : null}
        submitting={false}
        focus={toResult}
        onChange={none}
        onSubmit={none}
      />
    ),
  ],
  [
    'the reconsent',
    (limited) => (
      <ReconsentScreen
        documents={{ status: 'ready', pending: [] }}
        checks={{}}
        stale={false}
        result={limited ? waiting : null}
        submit="idle"
        focus={toResult}
        logout="idle"
        onCheck={none}
        onSubmit={none}
        onRetry={none}
        onLogout={none}
      />
    ),
  ],
  [
    'the signup',
    (limited) => (
      <SignupSchoolStep
        values={{ campus: 'CHUNCHEON', collegeCode: null, birthYear: null }}
        errors={{}}
        currentYear={2026}
        result={limited ? waiting : null}
        submitting={false}
        focus={toResult}
        onCollegeChange={none}
        onBirthYearChange={none}
        onSubmit={none}
        onBack={none}
      />
    ),
  ],
  [
    'the request of a code',
    (limited) => (
      <EmailRequestForm
        code={code('request', limited ? 'request-wait' : null)}
        email="student@kangwon.ac.kr"
        onEmailChange={none}
        onRequestCode={none}
      />
    ),
  ],
  [
    'the question of a code',
    (limited) => (
      <CodeQuestion
        code={code('code', limited ? 'verify-wait' : null)}
        from={null}
        help={{ accountLine: '', links: [] }}
        onReenterEmail={none}
        {...codeHandlers}
      />
    ),
  ],
  [
    'the code form of the account',
    (limited) => (
      <EmailCodeForm
        code={code('code', limited ? 'verify-wait' : null)}
        addressLabel="받는 주소"
        {...codeHandlers}
      />
    ),
  ],
  [
    'the recovery address',
    (limited) => (
      <RecoveryEmailScreen
        view={{
          step: 'request',
          code: code('request', limited ? 'request-wait' : null),
          email: 'roommate@example.com',
          consent: true,
        }}
        onEmailChange={none}
        onConsentChange={none}
        onReenterEmail={none}
        onChangeAddress={none}
        onCancelChange={none}
        onDelete={none}
        onConfirmDelete={none}
        onCancelDelete={none}
        {...codeHandlers}
      />
    ),
  ],
];

// A limit ends by itself and its words leave with the focus on them. Left on nothing, the next Tab would start from the top
// of the page (WCAG 2.4.3).
describe('the focus after the words of a limit leave', () => {
  it.each(forms)('goes to the button of %s', (_name, at) => {
    const { rerender } = render(at(true));
    expect(screen.getByRole('alert')).toHaveFocus();
    rerender(at(false));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.activeElement).toHaveAttribute('type', 'submit');
  });
});
