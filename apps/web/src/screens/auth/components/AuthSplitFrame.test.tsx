import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { HomeLink } from '@/screens/ui/frame';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import { AUTH_ARRIVAL_PATH } from '../model/arrival';
import { AuthSplitFrame } from './AuthSplitFrame';

// Marks the links that move inside the page: without a router, as here, next/link leaves a click to the browser, so a
// click cannot tell them from a plain link.
vi.mock('next/link', () => ({
  default: ({
    replace: _replace,
    children,
    ...props
  }: ComponentProps<'a'> & { replace?: boolean }) => (
    <a {...props} data-client-link="">
      {children}
    </a>
  ),
}));

describe('AuthSplitFrame', () => {
  // The frame of the screens before login (login, signup, password reset) and of a login state not confirmed.
  it('keeps the logo on the landing', () => {
    render(<AuthSplitFrame>content</AuthSplitFrame>);

    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute('href', '/');
  });

  // Kept in the router's memory, the landing would come back on the browser's forward after a login.
  it('opens the landing as a document of its own, unlike the logo of a signed-in screen', () => {
    const { unmount } = render(<AuthSplitFrame>content</AuthSplitFrame>);
    expect(screen.getByRole('link', { name: frameCopy.home })).not.toHaveAttribute(
      'data-client-link',
    );
    unmount();

    render(<HomeLink href={AUTH_ARRIVAL_PATH} />);
    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute('data-client-link');
  });
});
