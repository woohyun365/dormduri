import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import { AuthSplitFrame } from './AuthSplitFrame';

describe('AuthSplitFrame', () => {
  // The frame of the screens before login (login, signup, password reset) and of a login state not confirmed.
  it('keeps the logo on the landing', () => {
    render(<AuthSplitFrame>content</AuthSplitFrame>);

    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute('href', '/');
  });
});
