import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastDone } from '@/done/doneNotice';
import {
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
  AUTH_RESET_RESTART_REQUIRED_CODE,
  AUTH_VERIFICATION_CODE_MAX_ATTEMPTS,
  AUTH_VERIFICATION_GRANT_TTL_SECONDS,
  RESET_PASSWORD_VERIFICATION_CODE_TTL_SECONDS,
} from '@repo/account-contract';
import { authApi } from '@/auth/api';
import { useRedirectIfAuthenticated } from '@/auth/hooks';
import { CODE_RESEND_WAIT_SECONDS } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { codeStepCopy } from '@/screens/auth/model/codeStepCopy';
import { sessionNoticeCopy } from '@/screens/auth/model/frameCopy';
import {
  newPasswordCopy,
  newPasswordResultCopy,
  passwordResetCompleteCopy,
  passwordResetEmailCopy,
} from '@/screens/auth/model/passwordResetCopy';
import { questionName } from '@/screens/auth/model/question';
import { newPasswordRefusalCopy } from '@/screens/ui/model/formCopy';
import { requestCopy } from '@/screens/ui/model/requestCopy';
import PasswordResetPageClient from '../PasswordResetPageClient';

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
  return { ...actual, useRedirectIfAuthenticated: vi.fn() };
});

vi.mock('@/auth/api', () => ({
  authApi: { sendResetCode: vi.fn(), verifyResetCode: vi.fn(), resetPassword: vi.fn() },
}));

const mockSession = vi.mocked(useRedirectIfAuthenticated);
const mockSendCode = vi.mocked(authApi.sendResetCode);
const mockVerifyCode = vi.mocked(authApi.verifyResetCode);
const mockReset = vi.mocked(authApi.resetPassword);
const cancelSessionCheck = vi.fn();

const EMAIL = 'student@kangwon.ac.kr';
const PASSWORD = 'Dorm-life-2026';

function sessionIs(sessionStatus: ReturnType<typeof useRedirectIfAuthenticated>['sessionStatus']) {
  mockSession.mockReturnValue({ sessionStatus, cancelSessionCheck });
}

const title = () => screen.getByRole('heading', { level: 1 });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const field = (label: string) => screen.getByLabelText(label, { selector: 'input' });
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

async function toNewPassword() {
  await askForCode();
  await enterCode();
}

async function submitPassword(password = PASSWORD, confirm = password) {
  type(newPasswordCopy.label, password);
  type(newPasswordCopy.confirmLabel, confirm);
  await press(newPasswordCopy.submit);
}

// The password reset page with its real steps: what the member sees and can do, what is sent, and what a failure
// leaves. The service is the mock; the words come from the screens' own copy.
describe('PasswordResetPageClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    sessionIs('unauthenticated');
    mockSendCode.mockResolvedValue({ success: true });
    mockVerifyCode.mockResolvedValue({ success: true });
    mockReset.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sets a new password through the two steps and leads to the login', async () => {
    render(<PasswordResetPageClient />);
    expect(title()).toHaveTextContent(questionName(passwordResetEmailCopy.title));
    expect(document.body).toHaveFocus();

    await toNewPassword();
    expect(mockSendCode).toHaveBeenCalledWith(EMAIL);
    expect(mockVerifyCode).toHaveBeenCalledWith(EMAIL, '123456');
    expect(title()).toHaveTextContent(questionName(newPasswordCopy.title));
    expect(title()).toHaveFocus();
    expect(screen.getByText(EMAIL)).toBeInTheDocument();

    await submitPassword();
    expect(mockReset).toHaveBeenCalledExactlyOnceWith(EMAIL, PASSWORD);
    // A check still running could answer late and set the cookies the reset just cleared.
    expect(cancelSessionCheck).toHaveBeenCalled();
    expect(title()).toHaveTextContent(passwordResetCompleteCopy.title);
    expect(screen.getByRole('link', { name: passwordResetCompleteCopy.login })).toHaveAttribute(
      'href',
      '/login?reset=success',
    );
  });

  describe('the code', () => {
    it('names the address a code was asked for and why a mail may not come, for any address', async () => {
      render(<PasswordResetPageClient />);
      await askForCode();

      expect(screen.getByText(codeStepCopy.requestedAddress)).toBeInTheDocument();
      expect(screen.getByText(EMAIL)).toBeInTheDocument();
      expect(screen.getByText(passwordResetEmailCopy.helpUnregistered)).toBeInTheDocument();
      expect(field(emailCodeCopy.codeLabel)).toHaveFocus();
    });

    it('waits before another code and then asks for one', async () => {
      render(<PasswordResetPageClient />);
      await askForCode();

      const resend = button(new RegExp(`^${codeStepCopy.resend}`));
      expect(resend).toHaveAttribute('aria-disabled', 'true');
      expect(resend).toHaveTextContent(`${CODE_RESEND_WAIT_SECONDS}초`);
      fireEvent.click(resend);
      expect(mockSendCode).toHaveBeenCalledTimes(1);

      act(() => void vi.advanceTimersByTime(CODE_RESEND_WAIT_SECONDS * 1000));
      await press(codeStepCopy.resend);
      expect(mockSendCode).toHaveBeenCalledTimes(2);
      expect(lastDone()?.words).toBe(emailCodeCopy.requestedAgain);
      expect(field(emailCodeCopy.codeLabel)).toHaveFocus();
    });

    it('counts down the time the service asks to wait on the button', async () => {
      mockSendCode.mockResolvedValue({ success: false, retryAfterSeconds: 45 });
      render(<PasswordResetPageClient />);
      await askForCode();

      expect(screen.getByRole('alert')).toHaveTextContent(
        emailCodeCopy.notice['request-wait'].title,
      );
      const request = button(new RegExp(`^${emailCodeCopy.request}`));
      expect(request).toHaveTextContent('45초');
      act(() => void vi.advanceTimersByTime(45_000));
      expect(button(emailCodeCopy.request)).not.toHaveAttribute('aria-disabled');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('says a wrong code at the field, and after the last try takes only a new code', async () => {
      mockVerifyCode.mockResolvedValue({ success: false, code: 'AUTH_VERIFICATION_CODE_INVALID' });
      render(<PasswordResetPageClient />);
      await askForCode();
      await enterCode();
      expect(field(emailCodeCopy.codeLabel)).toBeInvalid();
      expect(screen.getByText(emailCodeCopy.codeInvalid)).toBeInTheDocument();

      for (let tries = 1; tries < AUTH_VERIFICATION_CODE_MAX_ATTEMPTS; tries += 1) {
        await enterCode();
      }
      expect(screen.getByRole('alert')).toHaveTextContent(
        emailCodeCopy.notice['attempts-exhausted'].title,
      );
      expect(field(emailCodeCopy.codeLabel)).toHaveValue('');
      await enterCode();
      await press(codeStepCopy.verify);
      expect(mockVerifyCode).toHaveBeenCalledTimes(AUTH_VERIFICATION_CODE_MAX_ATTEMPTS);
    });

    it('does not send a code whose time ran out', async () => {
      render(<PasswordResetPageClient />);
      await askForCode();
      act(() => void vi.advanceTimersByTime(RESET_PASSWORD_VERIFICATION_CODE_TTL_SECONDS * 1000));

      expect(screen.getByText(emailCodeCopy.codeExpired)).toBeInTheDocument();
      await enterCode();
      expect(mockVerifyCode).not.toHaveBeenCalled();
      expect(title()).toHaveTextContent(questionName(codeStepCopy.title));
    });

    it('drops an answer that comes after the member went back to the address', async () => {
      let answer!: (value: { success: true }) => void;
      mockVerifyCode.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      render(<PasswordResetPageClient />);
      await askForCode();
      await enterCode();
      fireEvent.click(button(emailCodeCopy.help.reenter));
      await act(async () => answer({ success: true }));

      expect(title()).toHaveTextContent(questionName(passwordResetEmailCopy.title));
      expect(field(emailCodeCopy.emailLabel)).toHaveValue(EMAIL);
    });
  });

  describe('the new password', () => {
    it.each([
      ['too short', 'short', 'short', newPasswordCopy.label],
      ['not repeated the same', PASSWORD, `${PASSWORD}-2`, newPasswordCopy.confirmLabel],
    ])('is not sent when it is %s', async (_name, password, confirm, refusedField) => {
      render(<PasswordResetPageClient />);
      await toNewPassword();
      await submitPassword(password, confirm);

      expect(mockReset).not.toHaveBeenCalled();
      expect(field(refusedField)).toBeInvalid();
      expect(field(refusedField)).toHaveFocus();
    });

    it.each([
      ['AUTH_PASSWORD_UNCHANGED', newPasswordRefusalCopy.unchanged],
      ['AUTH_PASSWORD_POLICY_VIOLATION', newPasswordRefusalCopy.policy],
    ])('says why the service refused it at the field (%s)', async (code, reason) => {
      const written = '서버 문장';
      mockReset.mockResolvedValue({ success: false, code, fieldErrors: { newPassword: written } });
      render(<PasswordResetPageClient />);
      await toNewPassword();
      await submitPassword();

      expect(screen.getByText(reason)).toBeInTheDocument();
      expect(screen.queryByText(written)).not.toBeInTheDocument();
      expect(field(newPasswordCopy.label)).toHaveFocus();
      expect(field(newPasswordCopy.label)).toHaveValue(PASSWORD);

      type(newPasswordCopy.label, `${PASSWORD}-2`);
      expect(screen.queryByText(reason)).not.toBeInTheDocument();
    });

    it('starts again without asking the service once the code check ran out', async () => {
      render(<PasswordResetPageClient />);
      await toNewPassword();
      act(() => void vi.advanceTimersByTime(AUTH_VERIFICATION_GRANT_TTL_SECONDS * 1000));
      await submitPassword();

      expect(mockReset).not.toHaveBeenCalled();
      expect(title()).toHaveTextContent(questionName(passwordResetEmailCopy.title));
      expect(screen.getByRole('alert')).toHaveTextContent(passwordResetEmailCopy.restart.title);
      expect(screen.getByRole('alert')).toHaveFocus();
      expect(field(emailCodeCopy.emailLabel)).toHaveValue(EMAIL);
    });

    it('starts again when the service no longer takes the code check, and drops what was typed', async () => {
      mockReset.mockResolvedValueOnce({ success: false, code: AUTH_RESET_RESTART_REQUIRED_CODE });
      render(<PasswordResetPageClient />);
      await toNewPassword();
      await submitPassword();
      expect(screen.getByRole('alert')).toHaveTextContent(passwordResetEmailCopy.restart.title);

      await toNewPassword();
      expect(field(newPasswordCopy.label)).toHaveValue('');
    });

    it('keeps what was typed after a network failure and takes another try', async () => {
      mockReset.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      render(<PasswordResetPageClient />);
      await toNewPassword();
      await submitPassword();

      expect(screen.getByRole('alert')).toHaveTextContent(newPasswordResultCopy.network.title);
      expect(screen.getByRole('alert')).toHaveFocus();
      expect(field(newPasswordCopy.label)).toHaveValue(PASSWORD);
      await press(newPasswordCopy.submit);
      expect(title()).toHaveTextContent(passwordResetCompleteCopy.title);
    });

    it('rests the button for the capacity wait and names no time', async () => {
      mockReset.mockResolvedValueOnce({
        success: false,
        code: AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
        retryAfterSeconds: 2,
      });
      render(<PasswordResetPageClient />);
      await toNewPassword();
      await submitPassword();

      expect(screen.getByRole('alert')).toHaveTextContent(
        `${newPasswordResultCopy.capacity.title}${requestCopy.retryLater}`,
      );
      expect(button(newPasswordCopy.submit)).toHaveAttribute('aria-disabled', 'true');
      await press(newPasswordCopy.submit);
      expect(mockReset).toHaveBeenCalledTimes(1);

      act(() => void vi.advanceTimersByTime(2000));
      await press(newPasswordCopy.submit);
      expect(mockReset).toHaveBeenCalledTimes(2);
    });

    it('holds the button with the time left of a request limit, also while the password is edited', async () => {
      mockReset.mockResolvedValueOnce({
        success: false,
        code: 'TOO_MANY_REQUESTS',
        retryAfterSeconds: 42,
      });
      render(<PasswordResetPageClient />);
      await toNewPassword();
      await submitPassword();
      type(newPasswordCopy.label, `${PASSWORD}-2`);

      expect(button(new RegExp(`^${newPasswordCopy.throttledSubmit}`))).toHaveAccessibleName(
        `${newPasswordCopy.throttledSubmit} · ${requestCopy.remaining} 42초`,
      );
    });

    it('is sent once when the button is pressed twice', async () => {
      mockReset.mockReturnValue(new Promise(() => undefined));
      render(<PasswordResetPageClient />);
      await toNewPassword();
      await submitPassword();
      await press(newPasswordCopy.submit);

      expect(mockReset).toHaveBeenCalledTimes(1);
      expect(field(newPasswordCopy.label)).toBeDisabled();
    });
  });

  describe('the login state', () => {
    it('lets the member start while it is checked, however long that takes', () => {
      sessionIs('loading');
      render(<PasswordResetPageClient />);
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
      render(<PasswordResetPageClient />);

      expect(field(emailCodeCopy.emailLabel)).toBeDisabled();
      expect(screen.getByText(sessionNoticeCopy.redirecting)).toBeInTheDocument();
    });
  });
});
