import { render } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRedirectIfAuthenticated } from '@/auth/hooks';
import {
  sendJourneySignal,
  watchJourneyScreen,
  type JourneyScreenSignals,
} from '@/observability/journey/journey-signal.client';
import SignupPageClient from './SignupPageClient';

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
  return { ...actual, useRedirectIfAuthenticated: vi.fn() };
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

vi.mock('@/observability/journey/journey-signal.client', () => ({
  sendJourneySignal: vi.fn(),
  watchJourneyScreen: vi.fn(() => vi.fn()),
}));
vi.mock('@/observability/sentry/action-span', () => ({
  withActionSpan: vi.fn((_name: string, action: () => Promise<unknown>) => action()),
}));

const mockSession = vi.mocked(useRedirectIfAuthenticated);
const mockSend = vi.mocked(sendJourneySignal);
const mockWatch = vi.mocked(watchJourneyScreen);
const cancelSessionCheck = vi.fn();

function sessionIs(sessionStatus: ReturnType<typeof useRedirectIfAuthenticated>['sessionStatus']) {
  mockSession.mockReturnValue({ sessionStatus, cancelSessionCheck });
}

function watched(): JourneyScreenSignals {
  expect(mockWatch).toHaveBeenCalledTimes(1);
  return mockWatch.mock.calls[0]![0];
}

// The signup page tells the flow hook when the journey watches the page: a signed-in member only passes through on the
// way to the arrival screen, so the page is watched once the session check finds a visitor who is not signed in.
describe('SignupPageClient journey watch', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('does not watch the page for a signed-in member on the way to the arrival screen', () => {
    sessionIs('authenticated');
    render(<SignupPageClient />);

    expect(mockWatch).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('waits for the session check, and watches the first step once it finds a visitor who is not signed in', () => {
    sessionIs('loading');
    const { rerender } = render(<SignupPageClient />);
    expect(mockWatch).not.toHaveBeenCalled();

    sessionIs('unauthenticated');
    rerender(<SignupPageClient />);

    expect(watched().entered()).toBe('signup_email_verification_entered');
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('watches the page from the answer on, when the check has it only after a wait', () => {
    sessionIs('loading');
    const { rerender } = render(<SignupPageClient />);
    expect(mockWatch).not.toHaveBeenCalled();

    sessionIs('unauthenticated');
    rerender(<SignupPageClient />);
    expect(watched().entered()).toBe('signup_email_verification_entered');
  });
});
