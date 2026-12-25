import { render, screen } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { serviceInquiryAddress } from '@/screens/ui/model/serviceNotices';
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

function restrictedProps(): LoginScreenProps {
  return {
    values: { email: 'student@kangwon.ac.kr', password: 'password123', rememberMe: false },
    fieldErrors: {},
    uiError: { status: 'restricted', message: loginCopy.restricted },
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

// A suspended or banned account, told after the right password (AU-R40) by an API that makes no restricted session: one
// sentence and the inquiry address the landing and the legal pages show (screens/ui/model/serviceNotices.ts, Owner
// 2026-12-14). Until when, why and the appeal are the restriction's page (screens/safety RestrictedScreen).
describe('LoginScreen restricted account', () => {
  it('tells the restriction and the inquiry address in one box', () => {
    render(<LoginScreen {...restrictedProps()} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(loginCopy.restricted);
    expect(alert).toHaveTextContent(serviceInquiryAddress);
    expect(alert.textContent).not.toMatch(INTERNAL_COPY_PATTERN);
    expect(alert).toHaveFocus();
    // The address is text to copy, not a link.
    expect(screen.queryByRole('link', { name: new RegExp(serviceInquiryAddress) })).toBeNull();
  });

  it('keeps what was typed and the button on for another account', () => {
    render(<LoginScreen {...restrictedProps()} />);

    expect(screen.getByLabelText(loginCopy.emailLabel)).toHaveValue('student@kangwon.ac.kr');
    expect(screen.getByRole('button', { name: loginCopy.submit })).toBeEnabled();
  });
});
