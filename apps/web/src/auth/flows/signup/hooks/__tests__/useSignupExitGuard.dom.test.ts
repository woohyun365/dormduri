import { act, renderHook, waitFor } from '@testing-library/react';
import type { MouseEvent } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSignupExitGuard } from '../useSignupExitGuard';

const goHome = vi.fn();

function renderGuard(shouldWarn: boolean) {
  return renderHook((props) => useSignupExitGuard({ shouldWarn: props.shouldWarn, goHome }), {
    initialProps: { shouldWarn },
  });
}

const nextPopState = () =>
  new Promise<void>((resolve) =>
    window.addEventListener('popstate', () => resolve(), { once: true }),
  );

async function goBack() {
  const popped = nextPopState();
  await act(async () => {
    history.back();
    await popped;
  });
}

function tryToUnload() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

const click = (init: Partial<MouseEvent<HTMLAnchorElement>> = {}) =>
  ({ preventDefault: vi.fn(), ...init }) as unknown as MouseEvent<HTMLAnchorElement>;

// What the router keeps in the entry has to survive: the guard adds to it.
const page = { page: 'signup' };

describe('useSignupExitGuard', () => {
  beforeEach(() => {
    goHome.mockReset();
    history.pushState({ page: 'before' }, '');
    history.pushState(page, '');
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses the browser's question on a reload or a closed tab only when something would be lost", () => {
    const { rerender } = renderGuard(false);
    expect(tryToUnload()).toBe(false);

    rerender({ shouldWarn: true });
    expect(tryToUnload()).toBe(true);
  });

  it('asks on going back, stays on the page and asks again the next time', async () => {
    const { result } = renderGuard(true);
    expect(history.state).toMatchObject(page);

    await goBack();
    expect(result.current.isAsking).toBe(true);
    expect(history.state).toEqual(page);

    act(() => result.current.stay());
    expect(result.current.isAsking).toBe(false);

    await goBack();
    expect(result.current.isAsking).toBe(true);
  });

  it('goes on to the page before signup when the member leaves by going back', async () => {
    const { result } = renderGuard(true);
    await goBack();
    act(() => result.current.leave());

    await waitFor(() => expect(history.state).toEqual({ page: 'before' }));
    expect(tryToUnload()).toBe(false);
    expect(goHome).not.toHaveBeenCalled();
  });

  it('goes home when the member leaves by the logo', () => {
    const { result } = renderGuard(true);
    const event = click();
    act(() => result.current.onHomeClick(event));
    expect(event.preventDefault).toHaveBeenCalled();
    expect(result.current.isAsking).toBe(true);

    act(() => result.current.leave());
    expect(goHome).toHaveBeenCalledTimes(1);
    expect(result.current.isAsking).toBe(false);
  });

  it('leaves the logo alone with nothing to lose, and when it opens another tab', () => {
    const { result, rerender } = renderGuard(false);
    const plain = click();
    act(() => result.current.onHomeClick(plain));
    expect(plain.preventDefault).not.toHaveBeenCalled();

    rerender({ shouldWarn: true });
    const newTab = click({ metaKey: true });
    act(() => result.current.onHomeClick(newTab));
    expect(newTab.preventDefault).not.toHaveBeenCalled();
    expect(result.current.isAsking).toBe(false);
  });

  it('goes back once after signup is done, without a question or an extra press', async () => {
    const { result, rerender } = renderGuard(true);
    rerender({ shouldWarn: false });
    await waitFor(() => expect(history.state).toEqual(page));

    await goBack();
    expect(history.state).toEqual({ page: 'before' });
    expect(result.current.isAsking).toBe(false);
  });

  it('still asks when something is typed again before the emptied form has taken its entry back', async () => {
    const { result, rerender } = renderGuard(true);
    const emptied = nextPopState();
    rerender({ shouldWarn: false });
    rerender({ shouldWarn: true });
    await act(() => emptied);

    await goBack();
    expect(result.current.isAsking).toBe(true);
    expect(history.state).toEqual(page);
  });

  it('takes its entry back once when the form is emptied twice before the return comes', async () => {
    // Counted here, as jsdom makes one return of two asked for together; a browser goes back twice and leaves signup.
    const back = vi.spyOn(history, 'back');
    const { rerender } = renderGuard(true);
    const emptied = nextPopState();
    rerender({ shouldWarn: false });
    rerender({ shouldWarn: true });
    rerender({ shouldWarn: false });
    await act(() => emptied);

    expect(back).toHaveBeenCalledOnce();
    expect(history.state).toEqual(page);
  });

  it('is not asked by a window over the page that closes on going back', async () => {
    const { result } = renderGuard(true);
    const guarded = history.state as object;
    history.pushState({ ...guarded, window: 'legal' }, '');

    await goBack();
    expect(history.state).toEqual(guarded);
    expect(result.current.isAsking).toBe(false);

    await goBack();
    expect(result.current.isAsking).toBe(true);
  });

  it('passes over its own entry for a member who returns to an empty signup and goes back', async () => {
    const first = renderGuard(true);
    first.unmount();
    const { result } = renderGuard(false);

    await goBack();
    await waitFor(() => expect(history.state).toEqual({ page: 'before' }));
    expect(result.current.isAsking).toBe(false);
  });
});
