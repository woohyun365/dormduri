import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NotificationFeed } from '../feed/notificationFeed';
import type { SeenTarget } from '../model/seenTargets';
import { useSeenTarget } from './useSeenTarget';

const at = (minute: number) => `2026-12-28T03:${String(minute).padStart(2, '0')}:00.000Z`;
const seen = (minute: number, id = 't1'): SeenTarget => ({
  target: { type: 'SUPPORT_TICKET', id },
  through: at(minute),
});

function countedFeed(first: number | null) {
  let count = first;
  const told = new Set<() => void>();
  const markSeen = vi.fn((_seen: SeenTarget) => Promise.resolve(true));
  const feed = {
    unreadCount: () => count,
    onUnreadCount: (listener: () => void) => {
      told.add(listener);
      return () => void told.delete(listener);
    },
    markSeen,
  } as unknown as NotificationFeed;
  const counts = (next: number) =>
    act(async () => {
      count = next;
      told.forEach((tell) => tell());
    });
  return { feed, markSeen, counts };
}
const showTab = (state: 'visible' | 'hidden') =>
  act(async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  });
const open = (feed: NotificationFeed | null, first: SeenTarget | null) =>
  renderHook(({ shown }) => useSeenTarget(feed, shown), { initialProps: { shown: first } });

afterEach(() => vi.restoreAllMocks());

describe('useSeenTarget', () => {
  it('marks what the page shows once, and again only when it shows something newer', async () => {
    const { feed, markSeen, counts } = countedFeed(3);
    const { rerender } = open(feed, null);
    expect(markSeen).not.toHaveBeenCalled();
    await act(async () => rerender({ shown: seen(1) }));
    await act(async () => rerender({ shown: seen(1) }));
    await counts(2);
    expect(markSeen.mock.calls).toEqual([[seen(1)]]);
    await act(async () => rerender({ shown: seen(5) }));
    expect(markSeen.mock.calls).toEqual([[seen(1)], [seen(5)]]);
  });

  it('asks nothing while nothing is unread or the count is not known', async () => {
    const { feed, markSeen, counts } = countedFeed(null);
    open(feed, seen(1));
    await counts(0);
    expect(markSeen).not.toHaveBeenCalled();
    await counts(1);
    expect(markSeen).toHaveBeenCalledExactlyOnceWith(seen(1));
  });

  it('waits until the tab is in view', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const { feed, markSeen } = countedFeed(1);
    open(feed, seen(1));
    expect(markSeen).not.toHaveBeenCalled();
    await showTab('visible');
    expect(markSeen).toHaveBeenCalledExactlyOnceWith(seen(1));
  });

  it('marks again after a mark that did not reach the service', async () => {
    const { feed, markSeen, counts } = countedFeed(2);
    markSeen.mockResolvedValueOnce(false);
    await act(async () => void open(feed, seen(1)));
    expect(markSeen).toHaveBeenCalledOnce();
    await counts(3);
    expect(markSeen).toHaveBeenCalledTimes(2);
  });

  it('does nothing without a feed, as for a suspended member', () => {
    expect(() => open(null, seen(1))).not.toThrow();
  });
});
