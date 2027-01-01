import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastDone } from '@/done/doneNotice';
import {
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
  AUTH_VERIFICATION_CODE_MAX_ATTEMPTS,
  parseDisplayIdentityNickname,
  type SignupResponse,
} from '@repo/account-contract';
import { getCollegeCatalog } from '@repo/profile-contract';
import { authApi } from '@/auth/api';
import { leaveForLanding, useRedirectIfAuthenticated } from '@/auth/hooks';
import { getSignupLegalDocumentsBundle } from '@/legal/api/legal-documents-bundle.api';
import { seedActiveLegalDocumentsBundle } from '@/legal/test-support/legal-seed-documents';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { CAMPUS_OPTIONS } from '@/screens/auth/model/campusOptions';
import { Callout } from '@/screens/ui/form/Callout';
import { CODE_RESEND_WAIT_SECONDS } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { codeStepCopy } from '@/screens/auth/model/codeStepCopy';
import { pickerCopy, sessionNoticeCopy } from '@/screens/auth/model/frameCopy';
import { questionName } from '@/screens/auth/model/question';
import {
  signupAcademicCopy,
  signupCompleteCopy,
  signupConsentCopy,
  signupCredentialsCopy,
  signupEmailCopy,
  signupExitCopy,
  signupFlowCopy,
  signupResultCopy,
} from '@/screens/auth/model/signupCopy';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import { newPasswordRefusalCopy } from '@/screens/ui/model/formCopy';
import { requestCopy } from '@/screens/ui/model/requestCopy';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import SignupPageClient from '../SignupPageClient';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

type ImageSource = string | { src: string };
const srcOf = (src: ImageSource) => (typeof src === 'string' ? src : src.src);

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    className,
  }: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: ImageSource }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={srcOf(src)} alt={alt} className={className} />
  ),
  getImageProps: ({ src, alt }: { src: ImageSource; alt: string }) => ({
    props: { src: srcOf(src), alt },
  }),
}));

vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useRedirectIfAuthenticated: vi.fn(), leaveForLanding: vi.fn() };
});

vi.mock('@/auth/api', () => ({
  authApi: {
    sendSignupCode: vi.fn(),
    verifyEmailCode: vi.fn(),
    validateSignupNickname: vi.fn(),
    signup: vi.fn(),
  },
}));

vi.mock('@/legal/api/legal-documents-bundle.api', () => ({
  getSignupLegalDocumentsBundle: vi.fn(),
}));

const mockSession = vi.mocked(useRedirectIfAuthenticated);
const mockSendCode = vi.mocked(authApi.sendSignupCode);
const mockVerifyCode = vi.mocked(authApi.verifyEmailCode);
const mockNickname = vi.mocked(authApi.validateSignupNickname);
const mockSignup = vi.mocked(authApi.signup);
const mockBundle = vi.mocked(getSignupLegalDocumentsBundle);
const cancelSessionCheck = vi.fn();

const EMAIL = 'student@kangwon.ac.kr';
const PASSWORD = 'Dorm-life-2026';
const NICKNAME = '감자친구';
const BIRTH_YEAR = new Date().getFullYear() - 22;
const CAMPUS = CAMPUS_OPTIONS[0]!;
const COLLEGE = getCollegeCatalog(CAMPUS.value).find((college) => college.isActive)!;
const bundle = seedActiveLegalDocumentsBundle();

function sessionIs(sessionStatus: ReturnType<typeof useRedirectIfAuthenticated>['sessionStatus']) {
  mockSession.mockReturnValue({ sessionStatus, cancelSessionCheck });
}

const title = () => screen.getByRole('heading', { level: 1 });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const field = (label: string) => screen.getByLabelText(label);
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(button(name));
  });
};

async function askForCode(email = EMAIL) {
  type(emailCodeCopy.emailLabel, email);
  await press(emailCodeCopy.request);
}

// The last digit sends the code.
async function enterCode(code = '123456') {
  await act(async () => type(emailCodeCopy.codeLabel, code));
}

async function toConsent() {
  await askForCode();
  await enterCode();
  await screen.findByLabelText(signupConsentCopy.all);
}

async function toNickname() {
  await toConsent();
  fireEvent.click(field(signupConsentCopy.all));
  await press(signupFlowCopy.next);
}

async function answerNickname(nickname = NICKNAME) {
  type(signupCredentialsCopy.nicknameLabel, nickname);
  await press(signupFlowCopy.next);
}

async function toPassword() {
  await toNickname();
  await answerNickname();
}

function fillPassword() {
  type(signupCredentialsCopy.password.label, PASSWORD);
  type(signupCredentialsCopy.password.confirmLabel, PASSWORD);
}

async function toCampus() {
  await toPassword();
  fillPassword();
  await press(signupFlowCopy.next);
}

// Picks as a keyboard does (a click without a press), so '다음' goes on.
async function pickAndGoOn(choice: string) {
  fireEvent.click(screen.getByRole('radio', { name: choice }));
  await press(signupFlowCopy.next);
}

async function toSchool() {
  await toCampus();
  await pickAndGoOn(CAMPUS.label);
  await pickAndGoOn('남성');
}

async function pick(label: string, option: string) {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  const sheet = await screen.findByRole('dialog', { name: pickerCopy.title(label) });
  fireEvent.click(within(sheet).getByRole('option', { name: option }));
}

async function fillSchool() {
  await pick(signupAcademicCopy.collegeLabel, COLLEGE.nameKo);
  await pick(signupAcademicCopy.birthYearLabel, signupAcademicCopy.birthYearOption(BIRTH_YEAR));
}

async function submitSignup(response?: SignupResponse | Error) {
  if (response instanceof Error) mockSignup.mockRejectedValueOnce(response);
  else if (response) mockSignup.mockResolvedValueOnce(response);
  await press(signupAcademicCopy.submit);
}

// The signup page's controller with the real steps: what is sent, where each answer leaves the member and what is
// kept. The service is the mock; the words come from the screens' own copy.
describe('SignupPageClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionIs('unauthenticated');
    mockSendCode.mockResolvedValue({ success: true });
    mockVerifyCode.mockResolvedValue({ success: true });
    mockNickname.mockResolvedValue({ success: true, nickname: NICKNAME });
    mockSignup.mockResolvedValue({ success: true } as SignupResponse);
    mockBundle.mockResolvedValue({ status: 'ready', bundle });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('signs up through one question after another and sends what each one took', async () => {
    render(<SignupPageClient />);
    expect(title()).toHaveTextContent(questionName(signupEmailCopy.title));
    await askForCode();
    expect(title()).toHaveTextContent(questionName(codeStepCopy.title));
    await enterCode();
    await screen.findByLabelText(signupConsentCopy.all);
    expect(title()).toHaveTextContent(questionName(signupConsentCopy.title));
    fireEvent.click(field(signupConsentCopy.all));
    await press(signupFlowCopy.next);
    expect(title()).toHaveTextContent(questionName(signupCredentialsCopy.nicknameTitle));
    await answerNickname();
    expect(title()).toHaveTextContent(questionName(signupCredentialsCopy.passwordTitle));
    fillPassword();
    await press(signupFlowCopy.next);
    expect(title()).toHaveTextContent(questionName(signupAcademicCopy.campusTitle));
    await pickAndGoOn(CAMPUS.label);
    expect(title()).toHaveTextContent(questionName(signupAcademicCopy.genderTitle));
    await pickAndGoOn('남성');
    expect(title()).toHaveTextContent(questionName(signupAcademicCopy.schoolTitle));
    await fillSchool();
    await submitSignup();

    expect(mockSendCode).toHaveBeenCalledExactlyOnceWith(EMAIL);
    expect(mockVerifyCode).toHaveBeenCalledTimes(1);
    expect(mockNickname).toHaveBeenCalledTimes(1);
    expect(mockBundle).toHaveBeenCalledTimes(1);

    expect(mockSignup).toHaveBeenCalledExactlyOnceWith({
      email: EMAIL,
      password: PASSWORD,
      nickname: NICKNAME,
      gender: 'M',
      campus: CAMPUS.value,
      collegeCode: COLLEGE.code,
      birthYear: BIRTH_YEAR,
      legalAcceptances: {
        termsVersionId: bundle.termsOfService.id,
        personalDataConsentVersionId: bundle.personalDataCollectionUseConsent.id,
        ageNoticeVersionId: bundle.age14OrAboveNotice.id,
        privacyPolicyVersionIdShown: bundle.privacyPolicy.id,
      },
    });
    // A check still running could answer late and clear the cookies signup just set.
    expect(cancelSessionCheck).toHaveBeenCalled();
    expect(title()).toHaveTextContent(signupCompleteCopy.title);
    expect(screen.getByText(signupCompleteCopy.greeting(NICKNAME))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: signupCompleteCopy.submit })).toHaveAttribute(
      'href',
      AUTH_ARRIVAL_PATH,
    );
  });

  it('shows no internal word on any step', async () => {
    const shown = () => {
      expect(document.body).toHaveTextContent(title().textContent);
      expect(document.body).not.toHaveTextContent(INTERNAL_COPY_PATTERN);
    };
    render(<SignupPageClient />);
    shown();
    await askForCode();
    shown();
    await enterCode();
    fireEvent.click(await screen.findByLabelText(signupConsentCopy.all));
    shown();
    await press(signupFlowCopy.next);
    shown();
    await answerNickname();
    fillPassword();
    shown();
    await press(signupFlowCopy.next);
    shown();
    await pickAndGoOn(CAMPUS.label);
    shown();
    await pickAndGoOn('남성');
    await fillSchool();
    shown();
    await submitSignup();
    expect(title()).toHaveTextContent(signupCompleteCopy.title);
    shown();
  });

  it('puts the focus on the title of each step the member arrives at, and on none at first', async () => {
    render(<SignupPageClient />);
    expect(document.body).toHaveFocus();

    await toConsent();
    expect(title()).toHaveTextContent(questionName(signupConsentCopy.title));
    expect(title()).toHaveFocus();

    await press(signupFlowCopy.previous);
    expect(title()).toHaveTextContent(questionName(signupEmailCopy.verifiedTitle));
    expect(title()).toHaveFocus();

    await press(signupFlowCopy.next);
    fireEvent.click(await screen.findByLabelText(signupConsentCopy.all));
    await press(signupFlowCopy.next);
    expect(title()).toHaveFocus();
    await answerNickname();
    expect(title()).toHaveFocus();
    fillPassword();
    await press(signupFlowCopy.next);
    expect(title()).toHaveFocus();
    await pickAndGoOn(CAMPUS.label);
    expect(title()).toHaveFocus();
    await pickAndGoOn('남성');
    expect(title()).toHaveFocus();
  });

  it('puts the focus in the field to type in where the member has a mouse', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: fine)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      render(<SignupPageClient />);
      await toNickname();
      expect(field(signupCredentialsCopy.nicknameLabel)).toHaveFocus();
      await answerNickname();
      expect(field(signupCredentialsCopy.password.label)).toHaveFocus();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('school email', () => {
    it('refuses an address that is not a school one before asking the service', async () => {
      render(<SignupPageClient />);
      await askForCode('student@gmail.com');

      expect(mockSendCode).not.toHaveBeenCalled();
      expect(field(emailCodeCopy.emailLabel)).toBeInvalid();
      expect(field(emailCodeCopy.emailLabel)).toHaveFocus();
    });

    it('says only that a code was asked for, with the way on for a registered address in the help', async () => {
      render(<SignupPageClient />);
      await askForCode();

      expect(screen.getByText(EMAIL)).toBeInTheDocument();
      expect(field(emailCodeCopy.codeLabel)).toHaveFocus();
      expect(screen.getByText(signupEmailCopy.helpRegistered)).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: signupEmailCopy.existingAccount.login }),
      ).toHaveAttribute('href', '/login');
    });

    it('tells an address outside the beta allowlist that only invited accounts sign up, at the address (AU-R158)', async () => {
      mockSendCode.mockResolvedValueOnce({ success: false, notInvited: true });
      render(<SignupPageClient />);
      await askForCode();

      const notice = screen.getByRole('alert');
      expect(notice).toHaveTextContent(emailCodeCopy.notice['request-not-invited'].title);
      expect(notice).toHaveTextContent(emailCodeCopy.notice['request-not-invited'].detail);
      expect(notice).toHaveFocus();
      expect(screen.queryByLabelText(emailCodeCopy.codeLabel)).not.toBeInTheDocument();
      expect(field(emailCodeCopy.emailLabel)).toHaveValue(EMAIL);
      // A caution note with its triangle (as for the resend wait), not the plain error line: the address is fine, the beta is closed.
      const icon = (box: Element) =>
        [...(box.querySelector('svg')?.classList ?? [])].find(
          (name) => name.startsWith('lucide-') && name !== 'lucide',
        );
      const { container: caution } = render(<Callout tone="caution" title="주의" />);
      expect(icon(notice)).toBe(icon(caution));
    });

    it('holds another code for the resend wait and then asks again for the same address', async () => {
      vi.useFakeTimers();
      render(<SignupPageClient />);
      await askForCode();

      await press(new RegExp(codeStepCopy.resend));
      expect(mockSendCode).toHaveBeenCalledTimes(1);

      act(() => void vi.advanceTimersByTime(CODE_RESEND_WAIT_SECONDS * 1000));
      await press(codeStepCopy.resend);
      expect(mockSendCode).toHaveBeenCalledTimes(2);
      expect(mockSendCode).toHaveBeenLastCalledWith(EMAIL);
      expect(lastDone()?.words).toBe(emailCodeCopy.requestedAgain);
      expect(field(emailCodeCopy.codeLabel)).toHaveFocus();
    });

    it('lets the member type another address after a code was asked for', async () => {
      render(<SignupPageClient />);
      await askForCode();
      await press(emailCodeCopy.help.reenter);

      expect(field(emailCodeCopy.emailLabel)).toHaveFocus();
      await askForCode('other@kangwon.ac.kr');
      expect(mockSendCode).toHaveBeenLastCalledWith('other@kangwon.ac.kr');
    });

    it('says a wrong code at the emptied field and stops after the tries a code has', async () => {
      mockVerifyCode.mockResolvedValue({
        success: false,
        code: 'AUTH_VERIFICATION_CODE_INVALID',
        error: 'refused',
      });
      render(<SignupPageClient />);
      await askForCode();

      await enterCode();
      expect(screen.getByText(emailCodeCopy.codeInvalid)).toBeInTheDocument();
      expect(field(emailCodeCopy.codeLabel)).toHaveValue('');
      expect(field(emailCodeCopy.codeLabel)).toHaveFocus();

      for (let tries = 1; tries < AUTH_VERIFICATION_CODE_MAX_ATTEMPTS; tries += 1)
        await enterCode();
      expect(screen.getByRole('alert')).toHaveTextContent(
        emailCodeCopy.notice['attempts-exhausted'].title,
      );
      await enterCode();
      await press(codeStepCopy.verify);
      expect(mockVerifyCode).toHaveBeenCalledTimes(AUTH_VERIFICATION_CODE_MAX_ATTEMPTS);
    });

    it('states the verified address to a member who comes back, with the way to another one', async () => {
      render(<SignupPageClient />);
      await toConsent();
      await press(signupFlowCopy.previous);

      expect(title()).toHaveTextContent(questionName(signupEmailCopy.verifiedTitle));
      expect(screen.getByText(EMAIL)).toBeInTheDocument();

      await press(signupEmailCopy.reenter);
      expect(field(emailCodeCopy.emailLabel)).toHaveFocus();
    });
  });

  describe('consents', () => {
    it('moves the focus to the first item left instead of going on', async () => {
      render(<SignupPageClient />);
      await toConsent();
      fireEvent.click(field(`${signupConsentCopy.required} ${signupConsentCopy.age}`));
      await press(signupFlowCopy.next);

      expect(title()).toHaveTextContent(questionName(signupConsentCopy.title));
      expect(field(`${signupConsentCopy.required} ${signupConsentCopy.terms}`)).toHaveFocus();
    });

    it('stops signup without the documents and reads them again on request', async () => {
      mockBundle.mockResolvedValueOnce({ status: 'unavailable' });
      render(<SignupPageClient />);
      await askForCode();
      await enterCode();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        signupConsentCopy.loadFailed.title,
      );
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

      await press(signupConsentCopy.loadFailed.retry);
      expect(await screen.findByLabelText(signupConsentCopy.all)).toBeInTheDocument();
    });

    it('asks again for every item when a document changed while signup was open', async () => {
      const changed = {
        ...bundle,
        termsOfService: { ...bundle.termsOfService, id: `${bundle.termsOfService.id}-next` },
      };
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      mockBundle.mockResolvedValue({ status: 'ready', bundle: changed });
      await submitSignup({ success: false, code: 'AUTH_LEGAL_ACCEPTANCE_STALE' });

      expect(await screen.findByRole('alert')).toHaveTextContent(signupConsentCopy.stale.title);
      for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).not.toBeChecked();

      fireEvent.click(field(signupConsentCopy.all));
      expect(screen.queryByText(signupConsentCopy.stale.title)).not.toBeInTheDocument();
      await press(signupFlowCopy.next);
      // What was typed in the later questions is still there.
      expect(field(signupCredentialsCopy.nicknameLabel)).toHaveValue(NICKNAME);
      await press(signupFlowCopy.next);
      expect(field(signupCredentialsCopy.password.label)).toHaveValue(PASSWORD);
      await press(signupFlowCopy.next);
      expect(screen.getByRole('radio', { name: CAMPUS.label })).toBeChecked();
      await press(signupFlowCopy.next);
      await press(signupFlowCopy.next);
      await submitSignup();
      expect(mockSignup.mock.lastCall?.[0].legalAcceptances.termsVersionId).toBe(
        changed.termsOfService.id,
      );
    });

    it('drops the checks when the documents cannot be read on the way back', async () => {
      render(<SignupPageClient />);
      await toNickname();
      mockBundle.mockResolvedValueOnce({ status: 'unavailable' });
      await press(signupFlowCopy.previous);
      await press(signupConsentCopy.loadFailed.retry);

      await screen.findByLabelText(signupConsentCopy.all);
      for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).not.toBeChecked();
    });
  });

  describe('login information', () => {
    it('goes on only with an answer that the nickname is free, without turning the button off', async () => {
      let answer: (value: { success: true; nickname: string }) => void = () => {};
      mockNickname.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      render(<SignupPageClient />);
      await toNickname();
      expect(button(signupFlowCopy.next)).toBeEnabled();
      await answerNickname();
      expect(title()).toHaveTextContent(questionName(signupCredentialsCopy.nicknameTitle));

      // The button rests while the check runs.
      await press(signupFlowCopy.next);
      expect(mockNickname).toHaveBeenCalledTimes(1);

      await act(async () => answer({ success: true, nickname: NICKNAME }));
      expect(title()).toHaveTextContent(questionName(signupCredentialsCopy.passwordTitle));
    });

    it('does not ask again for the nickname that passed, and asks for a changed one', async () => {
      render(<SignupPageClient />);
      await toPassword();
      await press(signupFlowCopy.previous);
      await press(signupFlowCopy.next);
      expect(title()).toHaveTextContent(questionName(signupCredentialsCopy.passwordTitle));
      expect(mockNickname).toHaveBeenCalledTimes(1);

      await press(signupFlowCopy.previous);
      mockNickname.mockResolvedValueOnce({ success: true, nickname: '옥수수친구' });
      await answerNickname('옥수수친구');
      expect(mockNickname).toHaveBeenCalledTimes(2);
      expect(title()).toHaveTextContent(questionName(signupCredentialsCopy.passwordTitle));
    });

    it('says why a nickname has the wrong form at going on, without asking the service', async () => {
      const mixed = '감자hi';
      render(<SignupPageClient />);
      await toNickname();
      await answerNickname(mixed);

      const refused = parseDisplayIdentityNickname(mixed);
      expect(field(signupCredentialsCopy.nicknameLabel)).toHaveAccessibleDescription(
        expect.stringContaining(refused.ok ? 'accepted' : refused.message),
      );
      expect(field(signupCredentialsCopy.nicknameLabel)).toBeInvalid();
      expect(field(signupCredentialsCopy.nicknameLabel)).toHaveFocus();
      expect(mockNickname).not.toHaveBeenCalled();
    });

    it('shows the reason of a nickname the service does not allow on the field', async () => {
      const reason = '닉네임에 사용할 수 없는 단어가 포함되어 있어요.';
      mockNickname.mockResolvedValueOnce({
        success: false,
        code: 'AUTH_SIGNUP_NICKNAME_NOT_ALLOWED',
        error: '입력값을 다시 확인해주세요.',
        userActionable: true,
        fieldErrors: { nickname: reason },
      });
      render(<SignupPageClient />);
      await toPassword();
      expect(screen.getByText(reason)).toBeInTheDocument();
      expect(field(signupCredentialsCopy.nicknameLabel)).toBeInvalid();
      expect(title()).toHaveTextContent(questionName(signupCredentialsCopy.nicknameTitle));
    });

    it('shows a taken nickname on the field and a failed check over the button, keeping the nickname', async () => {
      mockNickname
        .mockResolvedValueOnce({
          success: false,
          code: 'AUTH_NICKNAME_ALREADY_TAKEN',
          error: signupCredentialsCopy.nicknameTaken,
          userActionable: true,
          fieldErrors: { nickname: signupCredentialsCopy.nicknameTaken },
        })
        .mockRejectedValueOnce(new TypeError('offline'));
      render(<SignupPageClient />);
      await toPassword();
      expect(screen.getByText(signupCredentialsCopy.nicknameTaken)).toBeInTheDocument();
      expect(field(signupCredentialsCopy.nicknameLabel)).toBeInvalid();
      expect(field(signupCredentialsCopy.nicknameLabel)).toHaveFocus();

      await press(signupFlowCopy.next);
      expect(screen.getByRole('alert')).toHaveTextContent(
        signupCredentialsCopy.nicknameUnavailable,
      );
      expect(title()).toHaveTextContent(questionName(signupCredentialsCopy.nicknameTitle));
      expect(field(signupCredentialsCopy.nicknameLabel)).toHaveValue(NICKNAME);
    });

    it('says a check that failed in the words of the screen, not of the service', async () => {
      mockNickname.mockResolvedValueOnce({
        success: false,
        code: 'AUTH_SIGNUP_NICKNAME_VALIDATION_THROTTLED',
        error: '서버 문장',
        userActionable: true,
      });
      render(<SignupPageClient />);
      await toPassword();
      expect(screen.getByRole('alert')).toHaveTextContent(requestCopy.retryLater);
      expect(screen.queryByText(/서버 문장/u)).not.toBeInTheDocument();
    });

    it('does not let a late answer pass a nickname that changed meanwhile', async () => {
      let answer: (value: { success: true; nickname: string }) => void = () => {};
      mockNickname.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      render(<SignupPageClient />);
      await toPassword();
      type(signupCredentialsCopy.nicknameLabel, '옥수수');
      await act(async () => answer({ success: true, nickname: NICKNAME }));

      expect(title()).toHaveTextContent(questionName(signupCredentialsCopy.nicknameTitle));
      expect(field(signupCredentialsCopy.nicknameLabel)).toHaveValue('옥수수');
    });

    it('refuses a short password and then two that differ, at the field to fix', async () => {
      render(<SignupPageClient />);
      await toPassword();
      fillPassword();
      type(signupCredentialsCopy.password.label, 'short');
      await press(signupFlowCopy.next);
      expect(field(signupCredentialsCopy.password.label)).toBeInvalid();
      expect(field(signupCredentialsCopy.password.label)).toHaveFocus();

      type(signupCredentialsCopy.password.label, `${PASSWORD}-2`);
      await press(signupFlowCopy.next);
      expect(field(signupCredentialsCopy.password.confirmLabel)).toBeInvalid();
      expect(field(signupCredentialsCopy.password.confirmLabel)).toHaveFocus();
      expect(mockSignup).not.toHaveBeenCalled();
    });

    it('goes back to the email when its proof expired by the nickname check', async () => {
      mockNickname.mockResolvedValueOnce({
        success: false,
        code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
        error: signupEmailCopy.proofExpired.title,
        userActionable: true,
      });
      render(<SignupPageClient />);
      await toPassword();

      expect(title()).toHaveTextContent(questionName(signupEmailCopy.title));
      expect(screen.getByRole('alert')).toHaveTextContent(signupEmailCopy.proofExpired.title);
      expect(screen.getByRole('alert')).toHaveFocus();
    });
  });

  describe('school and the submit', () => {
    it('says at each question what is left open, at its first field, and goes no further', async () => {
      render(<SignupPageClient />);
      await toCampus();
      await press(signupFlowCopy.next);
      expect(screen.getByText(signupAcademicCopy.campusRequired)).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: CAMPUS.label })).toHaveFocus();
      await pickAndGoOn(CAMPUS.label);

      await press(signupFlowCopy.next);
      expect(screen.getByText(signupAcademicCopy.genderRequired)).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: '남성' })).toHaveFocus();
      await pickAndGoOn('남성');

      await press(signupAcademicCopy.submit);
      expect(screen.getByText(signupAcademicCopy.collegeRequired)).toBeInTheDocument();
      expect(screen.getByText(signupAcademicCopy.birthYearRequired)).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: signupAcademicCopy.collegeLabel })).toHaveFocus();
      expect(mockSignup).not.toHaveBeenCalled();
    });

    it('drops a college the newly picked campus does not have', async () => {
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      await press(signupFlowCopy.previous);
      await press(signupFlowCopy.previous);
      await pickAndGoOn(CAMPUS_OPTIONS[1]!.label);
      await press(signupFlowCopy.next);

      expect(
        screen.getByRole('combobox', { name: signupAcademicCopy.collegeLabel }),
      ).toHaveTextContent(signupAcademicCopy.collegePlaceholder);
      await press(signupAcademicCopy.submit);
      expect(mockSignup).not.toHaveBeenCalled();
    });

    it('takes the member back to a nickname that was taken meanwhile, with the rest kept', async () => {
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      await submitSignup({
        success: false,
        code: 'AUTH_NICKNAME_ALREADY_TAKEN',
        fieldErrors: { nickname: signupCredentialsCopy.nicknameTaken },
      });

      expect(title()).toHaveTextContent(questionName(signupCredentialsCopy.nicknameTitle));
      expect(screen.getByText(signupCredentialsCopy.nicknameTaken)).toBeInTheDocument();
      expect(field(signupCredentialsCopy.nicknameLabel)).toHaveFocus();

      mockNickname.mockResolvedValueOnce({ success: true, nickname: '옥수수' });
      await answerNickname('옥수수');
      expect(field(signupCredentialsCopy.password.label)).toHaveValue(PASSWORD);
      await press(signupFlowCopy.next);
      expect(screen.getByRole('radio', { name: CAMPUS.label })).toBeChecked();
      await press(signupFlowCopy.next);
      await press(signupFlowCopy.next);
      await submitSignup();
      expect(mockSignup.mock.lastCall?.[0].nickname).toBe('옥수수');
    });

    it('asks again for a nickname the submit was refused for, after a look at the step before', async () => {
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      await submitSignup({
        success: false,
        code: 'AUTH_NICKNAME_ALREADY_TAKEN',
        fieldErrors: { nickname: signupCredentialsCopy.nicknameTaken },
      });
      expect(mockNickname).toHaveBeenCalledTimes(1);

      await press(signupFlowCopy.previous);
      await screen.findByLabelText(signupConsentCopy.all);
      await press(signupFlowCopy.next);
      expect(field(signupCredentialsCopy.nicknameLabel)).toHaveValue(NICKNAME);
      await press(signupFlowCopy.next);
      expect(mockNickname).toHaveBeenCalledTimes(2);
    });

    it('takes the member back to a password the service refused, with its reason at the field', async () => {
      const written = '서버 문장';
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      await submitSignup({
        success: false,
        code: 'AUTH_PASSWORD_POLICY_VIOLATION',
        fieldErrors: { password: written },
      });

      expect(title()).toHaveTextContent(questionName(signupCredentialsCopy.passwordTitle));
      expect(field(signupCredentialsCopy.password.label)).toHaveAccessibleDescription(
        expect.stringContaining(newPasswordRefusalCopy.policy),
      );
      expect(screen.queryByText(written)).not.toBeInTheDocument();
      expect(field(signupCredentialsCopy.password.label)).toHaveFocus();
      await press(signupFlowCopy.previous);
      expect(field(signupCredentialsCopy.nicknameLabel)).toHaveValue(NICKNAME);
    });

    it('sends a member whose address already has an account to login', async () => {
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      await submitSignup({ success: false, code: 'AUTH_EMAIL_ALREADY_REGISTERED' });

      expect(title()).toHaveTextContent(questionName(signupEmailCopy.title));
      const notice = screen.getByRole('alert');
      expect(notice).toHaveTextContent(signupEmailCopy.registered.title);
      expect(notice).toHaveFocus();
      // The way to log in is the line under the form, not a link in the box (Owner 2026-12-22).
      expect(within(notice).queryByRole('link')).toBeNull();
      expect(
        screen.getByRole('link', { name: signupEmailCopy.existingAccount.login }),
      ).toHaveAttribute('href', '/login');
      // The proof is used up, so the address is typed and verified again.
      expect(button(emailCodeCopy.request)).toBeInTheDocument();
    });

    it('starts over at the email with the beta notice when the allowlist refused the submit (AU-R158)', async () => {
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      await submitSignup({ success: false, code: 'AUTH_SIGNUP_NOT_INVITED' } as SignupResponse);

      expect(title()).toHaveTextContent(questionName(signupEmailCopy.title));
      const notice = screen.getByRole('alert');
      expect(notice).toHaveTextContent(emailCodeCopy.notice['request-not-invited'].title);
      expect(notice).toHaveFocus();
      // The proof is used up, so the address is typed and verified again.
      expect(button(emailCodeCopy.request)).toBeInTheDocument();
    });

    it('keeps one beta notice when the member asks again for the address the submit was refused for', async () => {
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      await submitSignup({ success: false, code: 'AUTH_SIGNUP_NOT_INVITED' } as SignupResponse);
      // Back at the email first, so the queued answer below is used by this test alone.
      expect(title()).toHaveTextContent(questionName(signupEmailCopy.title));
      mockSendCode.mockResolvedValueOnce({ success: false, notInvited: true });

      await press(emailCodeCopy.request);

      // The code request answers in its own box at the address; the box of the submit goes.
      const notices = screen.getAllByRole('alert');
      expect(notices).toHaveLength(1);
      expect(notices[0]).toHaveTextContent(emailCodeCopy.notice['request-not-invited'].title);
      expect(notices[0]).toHaveFocus();
    });

    it('marks a college the service does not take any more', async () => {
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      await submitSignup({ success: false, code: 'AUTH_SIGNUP_COLLEGE_UNAVAILABLE' });

      expect(screen.getByText(signupAcademicCopy.collegeUnavailable)).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: signupAcademicCopy.collegeLabel })).toHaveFocus();
    });

    it('starts over at the email when its proof expired by the submit, keeping the address alone', async () => {
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      await submitSignup({ success: false, code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED' });

      expect(screen.getByRole('alert')).toHaveTextContent(signupEmailCopy.proofExpired.title);
      expect(field(emailCodeCopy.emailLabel)).toHaveValue(EMAIL);

      await press(emailCodeCopy.request);
      await enterCode();
      expect(await screen.findByLabelText(signupConsentCopy.all)).not.toBeChecked();
    });

    it('keeps everything typed after a request that did not go through, for another try', async () => {
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      await submitSignup(new TypeError('offline'));

      expect(screen.getByRole('alert')).toHaveTextContent(signupResultCopy.network.title);
      expect(screen.getByRole('alert')).toHaveTextContent(requestCopy.network);
      expect(screen.getByRole('alert')).toHaveFocus();
      expect(
        screen.getByRole('combobox', { name: signupAcademicCopy.collegeLabel }),
      ).toHaveTextContent(COLLEGE.nameKo);

      await submitSignup();
      expect(title()).toHaveTextContent(signupCompleteCopy.title);
    });

    it('rests the button for the wait a busy service gives, without a time in the sentence', async () => {
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      vi.useFakeTimers();
      await submitSignup({
        success: false,
        code: AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
        retryAfterSeconds: 2,
      });

      expect(screen.getByRole('alert')).toHaveTextContent(signupResultCopy.capacity.title);
      await press(signupAcademicCopy.submit);
      expect(mockSignup).toHaveBeenCalledTimes(1);

      act(() => void vi.advanceTimersByTime(2000));
      await press(signupAcademicCopy.submit);
      expect(mockSignup).toHaveBeenCalledTimes(2);
    });

    it('is sent once when the button is pressed twice', async () => {
      mockSignup.mockReturnValue(new Promise(() => undefined));
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      await submitSignup();
      await submitSignup();

      expect(mockSignup).toHaveBeenCalledTimes(1);
    });

    it('counts down the submission limit on the button and lets the notice go with it', async () => {
      render(<SignupPageClient />);
      await toSchool();
      await fillSchool();
      vi.useFakeTimers();
      await submitSignup({
        success: false,
        code: 'AUTH_SIGNUP_SUBMISSION_THROTTLED',
        retryAfterSeconds: 90,
      });

      expect(screen.getByRole('alert')).toHaveTextContent(signupResultCopy.throttled.title);
      await press(new RegExp(`^${signupAcademicCopy.throttledSubmit}`));
      // Going back does not shorten the wait.
      await press(signupFlowCopy.previous);
      await press(signupFlowCopy.next);
      await press(new RegExp(`^${signupAcademicCopy.throttledSubmit}`));
      expect(mockSignup).toHaveBeenCalledTimes(1);

      act(() => void vi.advanceTimersByTime(90_000));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(button(signupAcademicCopy.submit)).not.toHaveAttribute('aria-disabled');
    });
  });

  describe('session and leaving', () => {
    it('lets a new member start while the login state is checked, however long that takes', () => {
      sessionIs('loading');
      render(<SignupPageClient />);
      expect(field(emailCodeCopy.emailLabel)).toBeEnabled();
      expect(
        screen
          .queryAllByRole('status')
          .map((line) => line.textContent)
          .join(''),
      ).toBe('');
      expect(screen.queryByText(/로그인 상태를 확인하지 못했/)).toBeNull();
    });

    it('holds the form of a signed-in member who is on the way to the arrival screen', () => {
      sessionIs('authenticated');
      render(<SignupPageClient />);

      expect(field(emailCodeCopy.emailLabel)).toBeDisabled();
      expect(screen.getByText(sessionNoticeCopy.redirecting)).toBeInTheDocument();
    });

    it('asks before the logo throws away what was typed', async () => {
      render(<SignupPageClient />);
      type(emailCodeCopy.emailLabel, EMAIL);
      fireEvent.click(screen.getByRole('link', { name: frameCopy.home }));

      expect(screen.getByRole('alertdialog')).toHaveTextContent(signupExitCopy.title);
      await press(signupExitCopy.stay);
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(field(emailCodeCopy.emailLabel)).toHaveValue(EMAIL);

      fireEvent.click(screen.getByRole('link', { name: frameCopy.home }));
      await press(signupExitCopy.leave);
      expect(leaveForLanding).toHaveBeenCalledTimes(1);
    });

    it('keeps nothing typed in browser storage', async () => {
      const { unmount } = render(<SignupPageClient />);
      await toSchool();
      expect(sessionStorage).toHaveLength(0);
      expect(localStorage).toHaveLength(0);
      unmount();

      render(<SignupPageClient />);
      await waitFor(() => expect(title()).toHaveTextContent(questionName(signupEmailCopy.title)));
      expect(field(emailCodeCopy.emailLabel)).toHaveValue('');
    });
  });
});
