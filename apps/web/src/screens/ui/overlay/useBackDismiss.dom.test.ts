import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { afterWindowReturn, useBackDismiss } from './useBackDismiss';

/** Opens a window and waits for its history entry. `modeOnReturn` is the browser's scroll mode as the return comes. */
async function openWindow() {
  const onDismiss = vi.fn();
  // The page's own entry, which also drops what an earlier case left to go forward to.
  history.pushState({ page: 'signup' }, '');
  const under = history.length;
  const { unmount } = renderHook(() => useBackDismiss(onDismiss));
  await waitFor(() => expect(history.length).toBe(under + 1));
  const modeOnReturn = new Promise((resolve) =>
    window.addEventListener('popstate', () => resolve(history.scrollRestoration), { once: true }),
  );
  return { onDismiss, unmount, modeOnReturn };
}

// The pages after this one take the mode of the entry they are opened from: left on 'manual', going back to them
// would not come to the place the member was reading.
describe('useBackDismiss', () => {
  it("has its entry before any other event, so a quick return is the window's", async () => {
    const { unmount } = renderHook(() => useBackDismiss(vi.fn()));
    await Promise.resolve();
    expect(history.state).toHaveProperty('dormduriWindow');

    unmount();
    await waitFor(() => expect(history.scrollRestoration).toBe('auto'));
  });

  it.each([
    ['going back', () => history.back(), 1],
    ['another way', (unmount: () => void) => unmount(), 0],
  ])(
    'keeps the page still while a window closes by %s, then lets the browser keep scroll places again',
    async (_way, close, dismissed) => {
      const { onDismiss, unmount, modeOnReturn } = await openWindow();

      await act(async () => {
        close(unmount);
        expect(await modeOnReturn).toBe('manual');
      });

      await waitFor(() => expect(history.scrollRestoration).toBe('auto'));
      expect(onDismiss).toHaveBeenCalledTimes(dismissed);
    },
  );
});

describe('afterWindowReturn', () => {
  it('leaves at once while no window is on its way back', () => {
    const leave = vi.fn();
    afterWindowReturn(leave);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('leaves once the window that closed with the page took its entry back', async () => {
    const { unmount } = await openWindow();
    unmount();
    const at = vi.fn(() => history.state as unknown);
    const calledOff = vi.fn();
    afterWindowReturn(at);
    afterWindowReturn(calledOff)();
    expect(at).not.toHaveBeenCalled();

    await waitFor(() => expect(at).toHaveBeenCalledTimes(1));
    expect(at).toHaveReturnedWith({ page: 'signup' });
    expect(calledOff).not.toHaveBeenCalled();
  });
});
