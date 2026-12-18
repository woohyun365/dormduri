import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import { opensDocument } from '@/screens/ui/test-support/opensDocument';
import { AuthSplitFrame } from './AuthSplitFrame';

describe('AuthSplitFrame', () => {
  // The frame of the screens before login (login, signup, password reset) and of a login state not confirmed.
  it('keeps the logo on the landing', () => {
    render(<AuthSplitFrame>content</AuthSplitFrame>);

    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute('href', '/');
  });

  // Kept in the router's memory, the landing would come back on the browser's forward after a login.
  it('opens the landing as a document of its own', () => {
    render(<AuthSplitFrame>content</AuthSplitFrame>);

    expect(opensDocument(screen.getByRole('link', { name: frameCopy.home }))).toBe(true);
  });
});
