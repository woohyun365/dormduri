import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH_ARRIVAL_PATH } from '../../model/arrival';
import { CAMPUS_OPTIONS } from '../../model/campusOptions';
import { codeStepCopy } from '../../model/codeStepCopy';
import { questionName } from '../../model/question';
import { initialEmailCodeState, type EmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { formatRemainingTime } from '@/screens/ui/model/remainingTime';
import { EMPTY_SIGNUP_ACCOUNT } from '../../model/signupAccount';
import {
  signupAcademicCopy,
  signupCompleteCopy,
  signupCredentialsCopy,
  signupEmailCopy,
  signupFlowCopy,
  signupResultCopy,
} from '../../model/signupCopy';
import { INITIAL_SIGNUP_NICKNAME_VALIDATION_STATE } from '../../model/signupNicknameValidation';
import { SIGNUP_STEPS } from '../../model/signupSteps';
import { SignupCampusStep, SignupGenderStep, type SignupChoiceStepProps } from './SignupChoiceStep';
import { SignupCompleteStep } from './SignupCompleteStep';
import { SignupEmailStep, type SignupEmailStepProps } from './SignupEmailStep';
import { SignupNicknameStep, type SignupNicknameStepProps } from './SignupNicknameStep';
import { SignupPasswordStep } from './SignupPasswordStep';
import { SignupSchoolStep, type SignupSchoolStepProps } from './SignupSchoolStep';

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
    fireEvent.click(button(codeStepCopy.verify));

    expect(onRequestCode).not.toHaveBeenCalled();
    expect(onVerifyCode).not.toHaveBeenCalled();
  });

  it('shows the wait for another code in seconds on its button, and the reason to a screen reader', () => {
    const onRequestCode = vi.fn();
    show({ code: { ...codeState, requestWaitSeconds: 24 }, onRequestCode });
    const resend = button(new RegExp(`^${codeStepCopy.resend}.*24초`));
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

describe('SignupNicknameStep', () => {
  function show(props: Partial<SignupNicknameStepProps> = {}) {
    const onNext = vi.fn();
    render(
      <SignupNicknameStep
        nickname="감자"
        check={INITIAL_SIGNUP_NICKNAME_VALIDATION_STATE}
        focus={null}
        onChange={ignore}
        onNext={onNext}
        onBack={ignore}
        {...props}
      />,
    );
    return { onNext };
  }

  it('checks the nickname on Enter in its field, but not while a syllable is being composed', () => {
    const { onNext } = show();
    const nickname = field(signupCredentialsCopy.nicknameLabel);
    // The browser sends the form on an Enter nobody stopped.
    expect(fireEvent.keyDown(nickname, { key: 'Enter', isComposing: true })).toBe(false);
    expect(fireEvent.keyDown(nickname, { key: 'Enter' })).toBe(true);
    fireEvent.submit(nickname.closest('form')!);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('holds the button while a check runs and says so', () => {
    const { onNext } = show({ check: { status: 'checking', nicknameKey: '감자' } });
    fireEvent.click(button(signupFlowCopy.next));
    fireEvent.submit(field(signupCredentialsCopy.nicknameLabel).closest('form')!);
    expect(onNext).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(signupCredentialsCopy.nicknameChecking);
  });
});

describe('SignupPasswordStep', () => {
  function show() {
    render(
      <SignupPasswordStep
        email={EMAIL}
        values={{ password: 'onlyletters', passwordConfirm: 'onlyletters' }}
        errors={{}}
        focus={null}
        onChange={ignore}
        onNext={ignore}
        onBack={ignore}
      />,
    );
  }

  // No mix of character kinds is asked for (docs/policies/authentication.md AU-R139): the rules under the field are the
  // whole list, so a rule added here has to come from the policy first.
  it('lists the rules of a new password with their state, and no required mix of characters', () => {
    show();
    const rules = screen.getAllByRole('listitem').map((rule) => rule.textContent);
    expect(rules.filter((rule) => rule?.endsWith('충족'))).toHaveLength(5);
    expect(field(signupCredentialsCopy.password.label)).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
  });

  // The address was typed two questions ago, so a password manager finds the account's name here.
  it('names the account to a password manager and to nobody else', () => {
    show();
    const name = document.querySelector('input[autocomplete="username"]');
    expect(name).toHaveValue(EMAIL);
    expect(name?.closest('form')).toBe(field(signupCredentialsCopy.password.label).closest('form'));
    expect(name).toHaveAttribute('tabindex', '-1');
    expect(name).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('SignupCampusStep and SignupGenderStep', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  function show(
    props: Partial<SignupChoiceStepProps<(typeof CAMPUS_OPTIONS)[number]['value']>> = {},
  ) {
    const onChange = vi.fn();
    const onNext = vi.fn();
    render(
      <SignupCampusStep
        value={null}
        focus={null}
        onChange={onChange}
        onNext={onNext}
        onBack={ignore}
        {...props}
      />,
    );
    return { onChange, onNext };
  }
  const campus = (value: string) =>
    screen.getByRole('radio', {
      name: CAMPUS_OPTIONS.find((option) => option.value === value)!.label,
    });

  it('names the choices by the question and tells what cannot be changed later', () => {
    show();
    const name = questionName(signupAcademicCopy.campusTitle);
    expect(screen.getByRole('radiogroup', { name })).toHaveAccessibleDescription(
      signupAcademicCopy.fixed,
    );
    cleanup();
    render(
      <SignupGenderStep
        value={null}
        focus={null}
        onChange={ignore}
        onNext={ignore}
        onBack={ignore}
      />,
    );
    expect(
      screen.getByRole('radiogroup', { name: questionName(signupAcademicCopy.genderTitle) }),
    ).toHaveAccessibleDescription(signupAcademicCopy.fixed);
  });

  it.each(CAMPUS_OPTIONS)('says of $label only what its service is today', ({ value, label }) => {
    show({ value });
    if (value === 'CHUNCHEON') expect(screen.getByRole('status')).toBeEmptyDOMElement();
    else {
      expect(screen.getByRole('status')).toHaveTextContent(
        signupAcademicCopy.outsideChuncheon(label),
      );
    }
  });

  it('goes on by itself with a pressed choice, once', () => {
    vi.useFakeTimers();
    const { onChange, onNext } = show();
    fireEvent.click(campus('CHUNCHEON'), { detail: 1 });
    fireEvent.click(campus('CHUNCHEON'), { detail: 2 });
    expect(onChange).toHaveBeenCalledWith('CHUNCHEON');
    expect(onNext).not.toHaveBeenCalled();
    act(() => void vi.runAllTimers());
    expect(onNext).toHaveBeenCalledExactlyOnceWith('CHUNCHEON');
  });

  it('waits for the button after a choice made by the keyboard or a screen reader', () => {
    vi.useFakeTimers();
    const { onChange, onNext } = show({ value: 'SAMCHEOK' });
    fireEvent.click(campus('CHUNCHEON'), { detail: 0 });
    act(() => void vi.runAllTimers());
    expect(onChange).toHaveBeenCalledWith('CHUNCHEON');
    expect(onNext).not.toHaveBeenCalled();
    fireEvent.click(button(signupFlowCopy.next));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  // A screen reader's double tap is a whole press of a pointer that has no size.
  it('waits for the button after a double tap of a screen reader', () => {
    vi.useFakeTimers();
    const { onChange, onNext } = show();
    fireEvent(
      campus('CHUNCHEON'),
      Object.assign(new MouseEvent('pointerdown', { bubbles: true }), {
        pointerType: 'mouse',
        width: 0,
        height: 0,
        pressure: 0,
      }),
    );
    fireEvent.click(campus('CHUNCHEON'), { detail: 1 });
    act(() => void vi.runAllTimers());
    expect(onChange).toHaveBeenCalledWith('CHUNCHEON');
    expect(onNext).not.toHaveBeenCalled();
  });

  // Matching is not served there yet, and the line that says so would leave with the question (Owner 2026-12-29).
  it.each(CAMPUS_OPTIONS.filter((option) => option.value !== 'CHUNCHEON'))(
    'stays at a pressed $label until the button',
    ({ value }) => {
      vi.useFakeTimers();
      const { onChange, onNext } = show();
      fireEvent.click(campus(value), { detail: 1 });
      act(() => void vi.runAllTimers());
      expect(onChange).toHaveBeenCalledWith(value);
      expect(onNext).not.toHaveBeenCalled();
    },
  );
});

describe('SignupSchoolStep', () => {
  function show(props: Partial<SignupSchoolStepProps> = {}) {
    const onSubmit = vi.fn();
    render(
      <SignupSchoolStep
        values={EMPTY_SIGNUP_ACCOUNT}
        errors={{}}
        currentYear={2026}
        result={null}
        submitting={false}
        focus={null}
        onCollegeChange={ignore}
        onBirthYearChange={ignore}
        onSubmit={onSubmit}
        onBack={ignore}
        {...props}
      />,
    );
    return { onSubmit };
  }

  it('opens the colleges after a campus', () => {
    show();
    const college = () => screen.getByRole('combobox', { name: signupAcademicCopy.collegeLabel });
    expect(college()).toBeDisabled();
    expect(college()).toHaveTextContent(signupAcademicCopy.collegeNeedsCampus);
    cleanup();
    show({ values: { ...EMPTY_SIGNUP_ACCOUNT, campus: 'CHUNCHEON' } });
    expect(college()).toBeEnabled();
  });

  it('holds the fields and both ways on while the signup is sent', () => {
    const { onSubmit } = show({
      values: { ...EMPTY_SIGNUP_ACCOUNT, campus: 'CHUNCHEON' },
      submitting: true,
    });
    for (const picker of screen.getAllByRole('combobox')) expect(picker).toBeDisabled();
    expect(button(signupFlowCopy.previous)).toBeDisabled();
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
