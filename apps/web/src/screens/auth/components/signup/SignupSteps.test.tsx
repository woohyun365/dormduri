import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AUTH_ARRIVAL_PATH } from '../../model/arrival';
import { CAMPUS_OPTIONS } from '../../model/campusOptions';
import { initialEmailCodeState, type EmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { formatRemainingTime } from '@/screens/ui/model/remainingTime';
import { EMPTY_SIGNUP_ACCOUNT } from '../../model/signupAccount';
import {
  signupAcademicCopy,
  signupCompleteCopy,
  signupCredentialsCopy,
  signupEmailCopy,
  signupResultCopy,
} from '../../model/signupCopy';
import { INITIAL_SIGNUP_NICKNAME_VALIDATION_STATE } from '../../model/signupNicknameValidation';
import { SIGNUP_STEPS } from '../../model/signupSteps';
import { SignupAcademicStep, type SignupAcademicStepProps } from './SignupAcademicStep';
import { SignupCompleteStep } from './SignupCompleteStep';
import { SignupCredentialsStep, type SignupCredentialsStepProps } from './SignupCredentialsStep';
import { SignupEmailStep, type SignupEmailStepProps } from './SignupEmailStep';

const ignore = () => {};
const EMAIL = 'student@kangwon.ac.kr';
const field = (label: string) => screen.getByLabelText(label);
const button = (name: string | RegExp) => screen.getByRole('button', { name });

// What each step draws for a state its controller gives it; the states themselves are the controller's tests
// (src/auth/flows/signup).
describe('SignupEmailStep', () => {
  const codeState: EmailCodeState = {
    ...initialEmailCodeState,
    phase: 'code',
    requestedEmail: EMAIL,
    codeSecondsLeft: 540,
  };
  function show(props: Partial<SignupEmailStepProps>) {
    render(
      <SignupEmailStep
        email={EMAIL}
        onEmailChange={ignore}
        code={initialEmailCodeState}
        verified={false}
        onNext={ignore}
        returned={null}
        sessionUnavailable={false}
        redirecting={false}
        onRequestCode={ignore}
        onVerifyCode={ignore}
        onCodeChange={ignore}
        onReenterEmail={ignore}
        {...props}
      />,
    );
  }

  it('gives the fields the attributes browsers and phones read', () => {
    show({ preparing: true });
    expect(field(emailCodeCopy.emailLabel)).toHaveAttribute('autocomplete', 'email');
    expect(field(emailCodeCopy.emailLabel)).toHaveAttribute('inputmode', 'email');
    // The server's HTML has no script listening yet, so the form takes nothing it would lose.
    expect(field(emailCodeCopy.emailLabel).closest('form')).toHaveAttribute('inert');
  });

  it('offers the code from the mail to the field and says the time it has left', () => {
    show({ code: codeState });
    expect(field(emailCodeCopy.codeLabel)).toHaveAttribute('autocomplete', 'one-time-code');
    expect(field(emailCodeCopy.codeLabel)).toHaveAttribute('inputmode', 'numeric');
    expect(screen.getByRole('timer')).toHaveTextContent(formatRemainingTime(540).spoken);
  });

  it('sends nothing for a signed-in member on the way to the arrival screen', () => {
    const onRequestCode = vi.fn();
    const onVerifyCode = vi.fn();
    const props = { redirecting: true, onRequestCode, onVerifyCode };
    show(props);
    fireEvent.click(button(emailCodeCopy.request));
    cleanup();
    show({ ...props, code: { ...codeState, code: '123456' } });
    fireEvent.click(button(emailCodeCopy.verify));

    expect(onRequestCode).not.toHaveBeenCalled();
    expect(onVerifyCode).not.toHaveBeenCalled();
  });

  it('shows the wait for another code in seconds on its button, and the reason to a screen reader', () => {
    const onRequestCode = vi.fn();
    show({ code: { ...codeState, requestWaitSeconds: 24 }, onRequestCode });
    const resend = button(new RegExp(`^${emailCodeCopy.resend}.*24초`));
    expect(resend).toHaveAccessibleDescription(emailCodeCopy.resendWait('24초'));
    fireEvent.click(resend);
    expect(onRequestCode).not.toHaveBeenCalled();
  });

  it('says on the field that the time of the code ran out', () => {
    show({ code: { ...codeState, codeSecondsLeft: 0, expired: true } });
    expect(field(emailCodeCopy.codeLabel)).toBeInvalid();
    expect(field(emailCodeCopy.codeLabel)).toHaveAccessibleDescription(emailCodeCopy.codeExpired);
  });

  it('tells what to check and the way to another address when the mail does not come', () => {
    const onReenterEmail = vi.fn();
    show({ code: codeState, helpOpen: true, onReenterEmail });
    expect(screen.getByText(emailCodeCopy.help.spam)).toBeVisible();
    expect(screen.getByText(emailCodeCopy.help.resend)).toBeVisible();
    expect(screen.getByText(signupEmailCopy.helpRegistered)).toBeVisible();
    fireEvent.click(button(emailCodeCopy.help.reenter));
    expect(onReenterEmail).toHaveBeenCalledTimes(1);
  });
});

describe('SignupCredentialsStep', () => {
  function show(props: Partial<SignupCredentialsStepProps> = {}) {
    const onNicknameCheck = vi.fn();
    const onNext = vi.fn();
    render(
      <SignupCredentialsStep
        email={EMAIL}
        values={EMPTY_SIGNUP_ACCOUNT}
        nickname={INITIAL_SIGNUP_NICKNAME_VALIDATION_STATE}
        errors={{}}
        focus={null}
        onChange={ignore}
        onNicknameCheck={onNicknameCheck}
        onNext={onNext}
        onBack={ignore}
        {...props}
      />,
    );
    return { onNicknameCheck, onNext };
  }

  it('checks the nickname on Enter in its field, but not while a syllable is being composed', () => {
    const { onNicknameCheck, onNext } = show();
    const nickname = field(signupCredentialsCopy.nicknameLabel);
    fireEvent.keyDown(nickname, { key: 'Enter', isComposing: true });
    expect(onNicknameCheck).not.toHaveBeenCalled();

    expect(fireEvent.keyDown(nickname, { key: 'Enter' })).toBe(false);
    expect(onNicknameCheck).toHaveBeenCalledTimes(1);
    expect(onNext).not.toHaveBeenCalled();
  });

  it('holds the check button while a check runs and once it passed, and says both', () => {
    const { onNicknameCheck } = show({
      nickname: { status: 'available', nicknameKey: '감자', message: '' },
    });
    fireEvent.click(button(signupCredentialsCopy.nicknameChecked));
    expect(onNicknameCheck).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(signupCredentialsCopy.nicknameAvailable);
    expect(field(signupCredentialsCopy.nicknameLabel)).toHaveAccessibleDescription(
      new RegExp(signupCredentialsCopy.nicknameAvailable),
    );
  });

  // No mix of character kinds is asked for (docs/policies/authentication.md AU-R139): the rules under the field are the
  // whole list, so a rule added here has to come from the policy first.
  it('lists the rules of a new password with their state, and no required mix of characters', () => {
    show({
      values: { nickname: '', password: 'onlyletters', passwordConfirm: 'onlyletters' },
    });
    const rules = screen.getAllByRole('listitem').map((rule) => rule.textContent);
    expect(rules.filter((rule) => rule?.endsWith('충족'))).toHaveLength(5);
    expect(field(signupCredentialsCopy.password.label)).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
  });
});

describe('SignupAcademicStep', () => {
  function show(props: Partial<SignupAcademicStepProps> = {}) {
    const onSubmit = vi.fn();
    render(
      <SignupAcademicStep
        values={EMPTY_SIGNUP_ACCOUNT}
        errors={{}}
        currentYear={2026}
        result={null}
        submitting={false}
        focus={null}
        onCampusChange={ignore}
        onGenderChange={ignore}
        onCollegeChange={ignore}
        onBirthYearChange={ignore}
        onSubmit={onSubmit}
        onBack={ignore}
        {...props}
      />,
    );
    return { onSubmit };
  }

  it('tells what cannot be changed later, and opens the colleges after a campus', () => {
    show();
    expect(screen.getByText(signupAcademicCopy.fixed)).toBeInTheDocument();
    const college = screen.getByRole('combobox', { name: signupAcademicCopy.collegeLabel });
    expect(college).toBeDisabled();
    expect(college).toHaveTextContent(signupAcademicCopy.collegeNeedsCampus);
  });

  it.each(CAMPUS_OPTIONS)('says of $label only what its service is today', ({ value, label }) => {
    show({ values: { ...EMPTY_SIGNUP_ACCOUNT, campus: value } });
    const group = screen.getByRole('radiogroup', { name: signupAcademicCopy.campusLabel });
    if (value === 'CHUNCHEON') expect(group).not.toHaveAccessibleDescription();
    else {
      expect(group).toHaveAccessibleDescription(signupAcademicCopy.outsideChuncheon(label));
    }
  });

  it('holds the fields and both ways on while the signup is sent', () => {
    const { onSubmit } = show({ submitting: true });
    expect(screen.getByRole('radio', { name: CAMPUS_OPTIONS[0]!.label })).toBeDisabled();
    fireEvent.click(button(signupAcademicCopy.submit));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(signupAcademicCopy.submitting);
  });

  it.each(['network', 'server', 'capacity'] as const)(
    'explains the button with the %s result over it and leaves the next try open',
    (kind) => {
      const { onSubmit } = show({ result: { kind, waitSeconds: 0 } });
      const submit = button(signupAcademicCopy.submit);
      expect(submit).toHaveAccessibleDescription(new RegExp(signupResultCopy[kind].title));
      fireEvent.click(submit);
      expect(onSubmit).toHaveBeenCalledTimes(1);
    },
  );
});

describe('SignupCompleteStep', () => {
  it('ends the steps and leads to the arrival screen', () => {
    render(<SignupCompleteStep nickname="감자친구" />);
    expect(screen.getByText(signupCompleteCopy.greeting('감자친구'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: signupCompleteCopy.submit })).toHaveAttribute(
      'href',
      AUTH_ARRIVAL_PATH,
    );
    const current = screen.getAllByRole('listitem').filter((step) => step.ariaCurrent === 'step');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent(SIGNUP_STEPS.at(-1)!.label);
  });
});
