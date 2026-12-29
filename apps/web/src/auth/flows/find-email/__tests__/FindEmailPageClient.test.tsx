import { act, fireEvent, render, screen } from '@testing-library/react';
import type { AnchorHTMLAttributes, ImgHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_VERIFICATION_CODE_INVALID_CODE } from '@repo/account-contract';
import { authApi } from '@/auth/api';
import { forgetFoundLoginEmail, foundLoginEmail } from '@/auth/foundLoginEmail';
import { useRedirectIfAuthenticated } from '@/auth/hooks';
import { codeStepCopy } from '@/screens/auth/model/codeStepCopy';
import { flowMoveCopy, sessionNoticeCopy } from '@/screens/auth/model/frameCopy';
import { findEmailCopy as copy } from '@/screens/auth/model/findEmailCopy';
import { questionName } from '@/screens/auth/model/question';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import FindEmailPageClient from '../FindEmailPageClient';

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

// Without the app router next/link leaves a press to the browser, so this one says that the page moves within the app.
vi.mock('next/link', () => ({
  default: ({
    onNavigate,
    ...anchor
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { onNavigate?: () => void }) => (
    <a
      {...anchor}
      onClick={(event) => {
        event.preventDefault();
        onNavigate?.();
      }}
    />
  ),
}));

vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useRedirectIfAuthenticated: vi.fn() };
});

vi.mock('@/auth/api', () => ({
  authApi: { sendFindEmailCode: vi.fn(), verifyFindEmailCode: vi.fn() },
}));

const sendCode = vi.mocked(authApi.sendFindEmailCode);
const verifyCode = vi.mocked(authApi.verifyFindEmailCode);

const RECOVERY = 'roommate@example.com';
const LOGIN = 'student@kangwon.ac.kr';
const CODE = '123456';

function sessionIs(sessionStatus: ReturnType<typeof useRedirectIfAuthenticated>['sessionStatus']) {
  vi.mocked(useRedirectIfAuthenticated).mockReturnValue({
    sessionStatus,
    cancelSessionCheck: vi.fn(),
  });
}

const title = () => screen.getByRole('heading', { level: 1 });
const field = (label: string) => screen.getByLabelText(label, { selector: 'input' });
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

const leaveBy = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('link', { name }));
  });

async function askForCode(address = RECOVERY) {
  type(copy.label, address);
  await press(emailCodeCopy.request);
}

// The last digit sends the code.
async function enterCode(code = CODE) {
  await act(async () => type(emailCodeCopy.codeLabel, code));
}

/** Nothing typed or found is in the page's address, a cookie or the browser's storage. */
function expectNothingKept() {
  const kept = [
    window.location.href,
    document.cookie,
    JSON.stringify({ ...window.localStorage }),
    JSON.stringify({ ...window.sessionStorage }),
    JSON.stringify(window.history.state),
  ].join('\n');
  for (const secret of [RECOVERY, encodeURIComponent(RECOVERY), LOGIN, CODE]) {
    expect(kept).not.toContain(secret);
  }
}

// The email finding page (/find-email) with its real steps. The service is the mock; the words come from the screens'
// own copy.
describe('FindEmailPageClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    sessionIs('unauthenticated');
    sendCode.mockResolvedValue({ success: true });
    verifyCode.mockResolvedValue({ success: true, answer: LOGIN });
  });

  afterEach(() => {
    expectNothingKept();
    forgetFoundLoginEmail();
    vi.useRealTimers();
  });

  it('shows the login address for the right code and leads to the login and the password reset', async () => {
    render(<FindEmailPageClient />);
    expect(title()).toHaveTextContent(questionName(copy.title));

    await askForCode();
    expect(sendCode).toHaveBeenCalledExactlyOnceWith(RECOVERY);
    expect(title()).toHaveTextContent(questionName(codeStepCopy.title));
    expect(screen.getByText(RECOVERY)).toBeInTheDocument();
    expect(field(emailCodeCopy.codeLabel)).toHaveFocus();

    await enterCode();
    expect(verifyCode).toHaveBeenCalledExactlyOnceWith(RECOVERY, CODE);
    expect(title()).toHaveTextContent(questionName(copy.found.title));
    expect(title()).toHaveFocus();
    expect(screen.getByText(LOGIN)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: copy.found.login })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('link', { name: copy.found.reset })).toHaveAttribute(
      'href',
      '/password-reset',
    );
  });

  it('hands the address found to the login form by its way there only', async () => {
    render(<FindEmailPageClient />);
    await askForCode();
    await enterCode();
    expect(foundLoginEmail()).toBe('');

    await leaveBy(copy.found.reset);
    expect(foundLoginEmail()).toBe('');
    await leaveBy(copy.found.login);
    expect(foundLoginEmail()).toBe(LOGIN);
  });

  it('says of any address that a code may not come, and the same words for a wrong code', async () => {
    verifyCode.mockResolvedValue({ success: false, code: AUTH_VERIFICATION_CODE_INVALID_CODE });
    render(<FindEmailPageClient />);
    await askForCode();
    expect(screen.getByText(copy.helpUnregistered)).toBeInTheDocument();

    await enterCode('000000');
    expect(field(emailCodeCopy.codeLabel)).toHaveAccessibleDescription(
      expect.stringContaining(emailCodeCopy.codeInvalid),
    );
    expect(title()).toHaveTextContent(questionName(codeStepCopy.title));
    expect(screen.queryByText(LOGIN)).toBeNull();
  });

  it.each(['', 'roommate@', 'not an address'])(
    'asks for no code for %j and says so at the field',
    async (address) => {
      render(<FindEmailPageClient />);
      await askForCode(address);

      expect(sendCode).not.toHaveBeenCalled();
      expect(field(copy.label)).toHaveAccessibleDescription(copy.addressFormat);
      expect(field(copy.label)).toHaveFocus();
    },
  );

  it('waits out a request limit', async () => {
    sendCode.mockResolvedValue({ success: false, retryAfterSeconds: 60 });
    render(<FindEmailPageClient />);
    await askForCode();

    expect(screen.getByRole('alert')).toHaveTextContent(emailCodeCopy.notice['request-wait'].title);
    fireEvent.submit(field(copy.label).closest('form')!);
    expect(sendCode).toHaveBeenCalledTimes(1);
  });

  it('keeps the address when the request did not get through, for another try', async () => {
    sendCode.mockRejectedValueOnce(new TypeError('offline'));
    render(<FindEmailPageClient />);
    await askForCode();

    expect(screen.getByRole('alert')).toHaveTextContent(
      emailCodeCopy.notice['request-network'].title,
    );
    expect(field(copy.label)).toHaveValue(RECOVERY);
    await press(emailCodeCopy.request);
    expect(title()).toHaveTextContent(questionName(codeStepCopy.title));
  });

  it('goes back to another address from the mail help', async () => {
    render(<FindEmailPageClient />);
    await askForCode();
    await press(emailCodeCopy.help.reenter);

    expect(title()).toHaveTextContent(questionName(copy.title));
    expect(field(copy.label)).toHaveFocus();
  });

  it('leads someone without a recovery address to the FAQ and back to the login', () => {
    render(<FindEmailPageClient />);
    expect(screen.getByRole('link', { name: copy.noRecovery.faq })).toHaveAttribute(
      'href',
      '/support/faq',
    );
    expect(screen.getByRole('link', { name: flowMoveCopy.toLogin })).toHaveAttribute(
      'href',
      '/login',
    );
  });

  it('locks the form of a signed-in member on the way out', () => {
    sessionIs('authenticated');
    render(<FindEmailPageClient />);
    expect(screen.getByText(sessionNoticeCopy.redirecting)).toHaveAttribute('role', 'status');
    expect(field(copy.label)).toBeDisabled();
  });

  it('works while the login state is not confirmed', async () => {
    sessionIs('loading');
    render(<FindEmailPageClient />);
    expect(
      screen
        .queryAllByRole('status')
        .map((line) => line.textContent)
        .join(''),
    ).toBe('');
    expect(screen.queryByText(/로그인 상태를 확인하지 못했/)).toBeNull();
    await askForCode();
    expect(title()).toHaveTextContent(questionName(codeStepCopy.title));
  });
});
