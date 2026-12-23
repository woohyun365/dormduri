import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLeaveGuard } from './leave-guard';

// The browser's back and forward with unsaved changes (README §10): jsdom has no Navigation API, so a fake one sends the
// events. The real one runs in the browser flow (e2e/backoffice-flow.spec.ts).

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const traverseTo = vi.fn();
let navigation: EventTarget & { traverseTo: typeof traverseTo };

beforeEach(() => {
  navigation = Object.assign(new EventTarget(), { traverseTo });
  vi.stubGlobal('navigation', navigation);
  traverseTo.mockReturnValue({ committed: Promise.resolve(), finished: Promise.resolve() });
});
afterEach(() => {
  vi.unstubAllGlobals();
  traverseTo.mockReset();
  router.push.mockReset();
});

function Form({ dirty }: { readonly dirty: boolean }) {
  return <>{useLeaveGuard(dirty)}</>;
}

/** Sends a navigation as the browser does, and says whether the page stopped it. */
function navigates(
  fields: { type?: string; sameDocument?: boolean; cancelable?: boolean } = {},
): boolean {
  const { type = 'traverse', sameDocument = true, cancelable = true } = fields;
  const event = Object.assign(new Event('navigate', { cancelable }), {
    navigationType: type,
    destination: { key: 'entry-before', sameDocument },
  });
  act(() => void navigation.dispatchEvent(event));
  return event.defaultPrevented;
}
const dialog = () => screen.queryByRole('alertdialog', { name: '저장하지 않은 변경' });

describe('the browser back with unsaved changes', () => {
  it('asks first, stays on a no, and goes on to the same entry on a yes', async () => {
    render(<Form dirty />);
    expect(navigates()).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(dialog()).toBeNull();
    expect(traverseTo).not.toHaveBeenCalled();

    expect(navigates()).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: '저장하지 않고 떠나기' }));
    expect(traverseTo).toHaveBeenCalledExactlyOnceWith('entry-before');
    expect(navigates()).toBe(false);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('asks again when the confirmed move did not happen', async () => {
    traverseTo.mockImplementation(() => ({
      committed: Promise.reject(new Error('aborted')),
      finished: Promise.reject(new Error('aborted')),
    }));
    render(<Form dirty />);
    navigates();
    await userEvent.click(screen.getByRole('button', { name: '저장하지 않고 떠나기' }));
    expect(navigates()).toBe(true);
  });

  it.each([
    ['a link or a router move', { type: 'push' }],
    ['an entry of an earlier document, which the browser asks about', { sameDocument: false }],
    ['a move the browser does not let a page stop', { cancelable: false }],
  ])('leaves %s alone', (_, fields) => {
    render(<Form dirty />);
    expect(navigates(fields)).toBe(false);
    expect(dialog()).toBeNull();
  });

  it('does not ask without unsaved changes', () => {
    const { rerender } = render(<Form dirty />);
    rerender(<Form dirty={false} />);
    expect(navigates()).toBe(false);
    expect(dialog()).toBeNull();
  });
});
