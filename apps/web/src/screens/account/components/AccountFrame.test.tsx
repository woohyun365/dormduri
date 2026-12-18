import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import { AccountFrame } from './AccountFrame';

describe('AccountFrame', () => {
  // A signed-in member stays inside the service: the landing offers logging in and signing up (Owner 2026-12-18).
  it('sends the logo of every account page to the arrival screen, not the landing', () => {
    render(<AccountFrame>content</AccountFrame>);

    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute(
      'href',
      AUTH_ARRIVAL_PATH,
    );
  });
});
