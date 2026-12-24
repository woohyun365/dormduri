import { use } from 'react';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MatchingRoute from '../MatchingRoute';

const shell = vi.hoisted(() => ({ pending: null as Promise<void> | null }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/main/runtime/MainContexts', () => ({
  useMainShell: () => {
    if (shell.pending) use(shell.pending);
    return { campusOperated: false, viewer: {} };
  },
}));
vi.mock('@/main/tabs/profile/ProfileCompatibility', () => ({
  useDormitoryCompatibility: (viewer: unknown) => viewer,
}));

describe('MatchingRoute', () => {
  beforeEach(() => {
    shell.pending = null;
  });

  // The streamed tab and this fallback stand in the document together for a moment, so they cannot share an id (#785).
  it('names the waiting screen by its own heading and leaves the tab heading id to the tab', async () => {
    shell.pending = new Promise<void>(() => undefined);
    await act(async () => {
      render(<MatchingRoute />);
    });

    const heading = screen.getByRole('heading', { level: 1, name: '매칭 현황' });
    expect(document.getElementById('matching-tab-heading')).toBeNull();
    expect(screen.getByTestId('matching-tab-layout')).toHaveAttribute(
      'aria-labelledby',
      heading.id,
    );
  });
});
