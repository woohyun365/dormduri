import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initialEmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import {
  bothEmailsIntro,
  bothEmailsLoginCopy,
  campusNotOpen,
  loginEmailCopy,
  schoolEmailDue,
  signupCodeCopy,
  signupStartCopy,
} from '../model/bothEmailsCopy';
import { CAMPUS_OPTIONS } from '../model/campusOptions';
import { flowMoveCopy, stepBarCopy } from '../model/frameCopy';
import { loginCopy } from '../model/loginCopy';
import { INITIAL_LOGIN_FORM_VALUES } from '../model/loginForm';
import { signupAcademicCopy, signupEmailCopy, signupFlowCopy } from '../model/signupCopy';
import { BOTH_EMAILS_STEPS, SIGNUP_STEPS } from '../model/signupSteps';
import { LoginEmailOfferScreen } from './LoginEmailOfferScreen';
import { LoginScreen } from './LoginScreen';
import { SignupCampusStep } from './signup/SignupChoiceStep';
import { SignupCodeStep } from './signup/SignupCodeStep';
import { SignupCompleteStep } from './signup/SignupCompleteStep';
import { SignupEmailStep } from './signup/SignupEmailStep';
import { SignupFrame } from './signup/SignupFrame';
import { SignupLoginEmailStep } from './signup/SignupLoginEmailStep';
import { SignupStartStep } from './signup/SignupStartStep';

vi.mock('./art/rug-notebook-tall.webp', () => ({
  default: { src: '/media/rug-notebook-tall.webp', width: 1122, height: 1402 },
}));

const ignore = () => {};
const emailHandlers = {
  onEmailChange: ignore,
  onRequestCode: ignore,
  onVerifyCode: ignore,
  onCodeChange: ignore,
  onReenterEmail: ignore,
};
const codeAsked = {
  ...initialEmailCodeState,
  phase: 'code',
  requestedEmail: 'student@example.com',
  codeSecondsLeft: 540,
} as const;
const schoolStep = (
  <SignupEmailStep
    email=""
    code={initialEmailCodeState}
    verified={false}
    onNext={ignore}
    returned={null}
    redirecting={false}
    {...emailHandlers}
  />
);
const steps = () =>
  within(screen.getByRole('list', { name: signupFlowCopy.steps })).getAllByRole('listitem');

describe('the signup bar', () => {
  it('counts the address in daily use as a step only where the signup asks for it', () => {
    const { rerender } = render(<SignupFrame>{schoolStep}</SignupFrame>);
    expect(steps()).toHaveLength(SIGNUP_STEPS.length);
    expect(steps()[1]).toHaveTextContent(SIGNUP_STEPS[1].label);

    rerender(<SignupFrame bothEmails>{schoolStep}</SignupFrame>);
    expect(steps()).toHaveLength(BOTH_EMAILS_STEPS.length);
    expect(steps()[0]).toHaveAttribute('aria-current', 'step');
    expect(steps()[1]).toHaveTextContent(loginEmailCopy.label);
    expect(screen.getByText(bothEmailsIntro)).toBeInTheDocument();
  });

  it('has every step done and none current on the last screen', () => {
    render(
      <SignupFrame bothEmails complete>
        <SignupCompleteStep nickname="곰두리" />
      </SignupFrame>,
    );
    expect(screen.getByText(stepBarCopy.allDone(BOTH_EMAILS_STEPS.length))).toBeInTheDocument();
    for (const step of steps()) expect(step).not.toHaveAttribute('aria-current');
  });
});

describe('SignupStartStep', () => {
  afterEach(() => vi.useRealTimers());

  it('goes on with the way just pressed, and out to the login by its arrow', () => {
    vi.useFakeTimers();
    const onNext = vi.fn();
    render(<SignupStartStep value="signup-code" focus={null} onChange={ignore} onNext={onNext} />);
    const [, code] = signupStartCopy.options;
    const way = screen.getByRole('radio', { name: `${code.label} ${code.hint}` });
    fireEvent.pointerDown(way, { pointerType: 'touch', clientX: 10, clientY: 10 });
    fireEvent.click(way, { detail: 1, clientX: 10, clientY: 10 });
    act(() => vi.runAllTimers());

    expect(onNext).toHaveBeenCalledWith('signup-code');
    expect(screen.getByRole('link', { name: flowMoveCopy.toLogin })).toHaveAttribute(
      'href',
      '/login',
    );
    // What cannot be changed later is the campus and the gender, not the way in.
    expect(screen.queryByText(signupAcademicCopy.fixed)).not.toBeInTheDocument();
  });
});

describe('SignupCodeStep', () => {
  const show = (props: Partial<Parameters<typeof SignupCodeStep>[0]> = {}) => {
    const onNext = vi.fn();
    render(
      <SignupCodeStep
        code="EXAMPLE"
        focus={null}
        onChange={ignore}
        onNext={onNext}
        onBack={ignore}
        {...props}
      />,
    );
    return { onNext, field: screen.getByLabelText(signupCodeCopy.label) };
  };

  it('says where the code is, and in its place what is wrong with the code', () => {
    const { field } = show();
    expect(field).toHaveAccessibleDescription(signupCodeCopy.hint);
  });

  it('ties an unusable code to the field', () => {
    const { field } = show({ error: signupCodeCopy.unusable });
    expect(field).toBeInvalid();
    expect(field).toHaveAccessibleDescription(signupCodeCopy.unusable);
    expect(screen.queryByText(signupCodeCopy.hint)).not.toBeInTheDocument();
  });

  it('moves the focus to the field after an error', () => {
    const { field } = show({ error: signupCodeCopy.unusable, focus: { target: 'code', id: 1 } });
    expect(field).toHaveFocus();
  });

  it('asks once while a check runs, and says it runs', () => {
    const { onNext, field } = show({ checking: true });
    fireEvent.submit(field.closest('form')!);
    expect(onNext).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(signupCodeCopy.checking);
  });
});

describe('SignupLoginEmailStep', () => {
  const show = (props: Partial<Parameters<typeof SignupLoginEmailStep>[0]> = {}) =>
    render(
      <SignupLoginEmailStep
        email=""
        code={initialEmailCodeState}
        verified={false}
        onNext={ignore}
        onBack={ignore}
        {...emailHandlers}
        {...props}
      />,
    );

  it('says what the address is for at its field', () => {
    show();
    expect(screen.getByLabelText(loginEmailCopy.label)).toHaveAccessibleDescription(
      loginEmailCopy.hint,
    );
  });

  it('says of any address, in the mail help, that one in use gets a mail in place of a code', () => {
    show({ code: codeAsked, helpOpen: true });
    expect(screen.getByText(loginEmailCopy.helpRegistered)).toBeVisible();
  });

  it('goes on from a verified address without another code', () => {
    const onNext = vi.fn();
    show({ email: 'student@example.com', verified: true, onNext });
    expect(screen.getByText('student@example.com')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: signupFlowCopy.next }));
    expect(onNext).toHaveBeenCalledTimes(1);
  });
});

describe('the mail help of the school address', () => {
  it.each([
    [false, signupEmailCopy.helpRegistered],
    [true, loginEmailCopy.helpRegistered],
  ])('tells what an address in use gets (both emails: %s)', (bothEmails, line) => {
    render(
      <SignupFrame bothEmails={bothEmails}>
        <SignupEmailStep
          {...schoolStep.props}
          email="student@kangwon.ac.kr"
          code={codeAsked}
          helpOpen
        />
      </SignupFrame>,
    );
    expect(screen.getByText(line)).toBeVisible();
  });
});

describe('SignupCampusStep with the campuses of the term', () => {
  const samcheok = CAMPUS_OPTIONS.find(({ value }) => value === 'SAMCHEOK')!;
  const show = (campuses: readonly ('SAMCHEOK' | 'DOGYE')[]) =>
    render(
      <SignupCampusStep
        value="SAMCHEOK"
        focus={null}
        onChange={ignore}
        onNext={ignore}
        onBack={ignore}
        notOpen={{ term: 1, campuses }}
      />,
    );

  it('says so of a campus that does not open, and nothing of one that does', () => {
    const { unmount } = show(['SAMCHEOK']);
    expect(screen.getByRole('status')).toHaveTextContent(campusNotOpen(samcheok.label, 1));
    unmount();
    show(['DOGYE']);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});

describe('SignupCompleteStep', () => {
  it('names the last day for the school address only to a member who came by a code', () => {
    const line = '3월 30일까지 학교 이메일을 확인해 주세요.';
    expect(schoolEmailDue('2027-03-30')).toBe(line);
    const { rerender } = render(<SignupCompleteStep nickname="곰두리" confirmBy="2027-03-30" />);
    expect(screen.getByText(line)).toBeVisible();
    rerender(<SignupCompleteStep nickname="곰두리" />);
    expect(screen.queryByText(line)).not.toBeInTheDocument();
  });
});

describe('LoginScreen with both emails', () => {
  it('asks for an email of either kind and has no way to find it', () => {
    render(
      <LoginScreen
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
        bothEmails
      />,
    );
    expect(screen.getByLabelText(bothEmailsLoginCopy.emailLabel)).toHaveAccessibleDescription(
      bothEmailsLoginCopy.description,
    );
    expect(screen.queryByRole('link', { name: loginCopy.findEmail })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: bothEmailsLoginCopy.signup })).toHaveAttribute(
      'href',
      '/signup',
    );
  });
});

describe('LoginEmailOfferScreen', () => {
  const show = (code: Parameters<typeof LoginEmailOfferScreen>[0]['code'], onLater = ignore) =>
    render(<LoginEmailOfferScreen email="" code={code} onLater={onLater} {...emailHandlers} />);

  it('lets the member go on without an address', () => {
    const onLater = vi.fn();
    show(initialEmailCodeState, onLater);
    expect(screen.getByRole('button', { name: emailCodeCopy.request })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: loginEmailCopy.offer.later }));
    expect(onLater).toHaveBeenCalledTimes(1);
  });

  it('asks a signed-in member for the code with no way to the login', () => {
    show(codeAsked);
    expect(screen.getByLabelText(emailCodeCopy.codeLabel)).toBeEnabled();
    expect(screen.queryByRole('link', { name: signupEmailCopy.existingAccount.login })).toBeNull();
    // A code goes to any address here, so nothing says that one in use gets another mail.
    const help = screen.getByText(emailCodeCopy.help.spam).closest('ul')!;
    expect(within(help).getAllByRole('listitem', { hidden: true })).toHaveLength(2);
  });
});
