import { render, screen } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { serviceInquiryAddress, serviceInquiryLabel } from '@/screens/ui/model/serviceNotices';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { loginCopy } from '../model/loginCopy';
import { LoginScreen, type LoginScreenProps } from './LoginScreen';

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

const ignore = () => {};

function restrictedProps(period: string): LoginScreenProps {
  return {
    values: { email: 'student@kangwon.ac.kr', password: 'password123', rememberMe: false },
    fieldErrors: {},
    uiError: { status: 'restricted', message: loginCopy.restricted, period },
    routeStatus: null,
    sessionUnavailable: false,
    submitting: false,
    redirecting: false,
    locked: false,
    waiting: false,
    waitSeconds: 0,
    lastInvalidField: null,
    invalidSubmitCount: 0,
    onEmailChange: ignore,
    onPasswordChange: ignore,
    onRememberMeChange: ignore,
    onSubmit: ignore,
  };
}

// A suspended or banned account, told after the right password (AU-R40): the restriction, how long it lasts and where
// to appeal. Until the operations side sets a way to appeal without logging in, the appeal names the inquiry address
// the landing and the legal pages show (screens/ui/model/serviceNotices.ts, Owner 2026-12-14).
describe('LoginScreen restricted account', () => {
  it.each([
    loginCopy.restrictedUntil('2027년 1월 15일 오후 3:00'),
    loginCopy.restrictedOpenEnded,
    loginCopy.restrictedBanned,
  ])('tells the restriction, the period %s and where to appeal', (period) => {
    render(<LoginScreen {...restrictedProps(period)} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(loginCopy.restricted);
    expect(alert).toHaveTextContent(period);
    expect(alert).toHaveTextContent(serviceInquiryLabel);
    expect(alert).toHaveTextContent(serviceInquiryAddress);
    expect(alert.textContent).not.toMatch(INTERNAL_COPY_PATTERN);
    expect(alert).toHaveFocus();
    // The address is text to copy, not a link.
    expect(screen.queryByRole('link', { name: new RegExp(serviceInquiryAddress) })).toBeNull();
  });

  it('keeps what was typed and the button on for another account', () => {
    render(<LoginScreen {...restrictedProps(loginCopy.restrictedBanned)} />);

    expect(screen.getByLabelText(loginCopy.emailLabel)).toHaveValue('student@kangwon.ac.kr');
    expect(screen.getByRole('button', { name: loginCopy.submit })).toBeEnabled();
  });
});
