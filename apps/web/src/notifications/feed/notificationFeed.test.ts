// @vitest-environment jsdom
import type { ReceivedNotification } from '@repo/notifications-contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeConnectionOptions } from '@/realtime/realtimeConnection';
import { notificationsApi } from '../api/notificationsApi';
import { createNotificationFeed, HIDDEN_MS, LEAVE_MS } from './notificationFeed';

const connection = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn() }));
let options: RealtimeConnectionOptions;
vi.mock('@/realtime/realtimeConnection', () => ({
  createRealtimeConnection: (given: RealtimeConnectionOptions) => {
    options = given;
    return connection;
  },
}));
vi.mock('../api/notificationsApi', () => ({
  notificationsApi: { unreadCount: vi.fn(), markTargetRead: vi.fn() },
}));

const readCount = vi.mocked(notificationsApi.unreadCount);
const markTarget = vi.mocked(notificationsApi.markTargetRead);
const counted = (unreadCount: number) => ({ ok: true as const, data: { unreadCount } });
const occurredAt = '2026-12-22T01:00:00.000Z';
const notification = {
  id: 'n1',
  kind: 'CHAT_THREAD_CREATED',
  target: { type: 'CHAT_THREAD', id: 'c1' },
  payload: { occurredAt },
  sender: { type: 'USER', displayName: '민지' },
  subject: null,
  readAt: null,
  createdAt: occurredAt,
} satisfies ReceivedNotification;
const event = (schemaVersion = 2) => ({
  schemaVersion,
  eventId: 'e1',
  eventType: 'notification.created',
  occurredAt,
  payload: { notification },
});

const settle = () => vi.advanceTimersByTimeAsync(0);
function showTab(state: 'visible' | 'hidden') {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
}
const leaves: (() => void)[] = [];
function followed() {
  const feed = createNotificationFeed();
  leaves.push(feed.follow());
  return feed;
}

beforeEach(() => {
  vi.useFakeTimers();
  readCount.mockResolvedValue(counted(0));
});
afterEach(() => {
  leaves.splice(0).forEach((leave) => leave());
  vi.advanceTimersByTime(LEAVE_MS);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe('createNotificationFeed', () => {
  it('reads the count from the service first and opens the notifications connection', async () => {
    readCount.mockResolvedValue(counted(3));
    const feed = followed();
    const changed = vi.fn();
    feed.onUnreadCount(changed);
    expect(options).toMatchObject({
      namespace: '/notifications',
      eventName: 'notification.event',
    });
    expect(connection.start).toHaveBeenCalledOnce();
    expect(feed.unreadCount()).toBeNull();
    await settle();
    expect(feed.unreadCount()).toBe(3);
    expect(changed).toHaveBeenCalledOnce();
  });

  it('hands on an arrival and takes the count from the service, also when it comes twice', async () => {
    const feed = followed();
    const arrived = vi.fn();
    feed.onArrival(arrived);
    await settle();
    readCount.mockResolvedValue(counted(1));
    options.onEvent(event());
    options.onEvent(event());
    await settle();
    expect(arrived).toHaveBeenCalledWith(notification);
    expect(feed.unreadCount()).toBe(1);
  });

  it('reads again instead of drawing an event of a version it does not know', async () => {
    const feed = followed();
    const arrived = vi.fn();
    const stale = vi.fn();
    feed.onArrival(arrived);
    feed.onStale(stale);
    options.onEvent(event(3));
    expect(arrived).not.toHaveBeenCalled();
    expect(stale).toHaveBeenCalledOnce();
  });

  it('reads the count and the list again when the connection opened, ended or the network is back', async () => {
    const feed = followed();
    const stale = vi.fn();
    feed.onStale(stale);
    await settle();
    readCount.mockClear();
    options.onOpen();
    await settle();
    options.onEnd();
    await settle();
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(stale).toHaveBeenCalledTimes(3);
    expect(readCount).toHaveBeenCalledTimes(3);
    expect(connection.start).toHaveBeenCalledTimes(2);
  });

  it('runs one count read at a time and one more after it, so the last answer is the newest', async () => {
    const answers: ((value: ReturnType<typeof counted>) => void)[] = [];
    readCount.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const feed = followed();
    feed.refreshCount();
    feed.refreshCount();
    expect(readCount).toHaveBeenCalledOnce();
    answers[0]?.(counted(5));
    await settle();
    expect(readCount).toHaveBeenCalledTimes(2);
    answers[1]?.(counted(4));
    await settle();
    expect(feed.unreadCount()).toBe(4);
    expect(readCount).toHaveBeenCalledTimes(2);
  });

  it('keeps the count when a read fails and drops it when the session is over', async () => {
    readCount.mockResolvedValueOnce(counted(2));
    const feed = followed();
    await settle();
    readCount.mockRejectedValueOnce(new TypeError('offline'));
    feed.refreshCount();
    await settle();
    readCount.mockResolvedValueOnce({ ok: false, status: 503 });
    feed.refreshCount();
    await settle();
    expect(feed.unreadCount()).toBe(2);
    readCount.mockResolvedValueOnce({ ok: false, status: 401 });
    feed.refreshCount();
    await settle();
    expect(feed.unreadCount()).toBe(0);
  });

  it('reads the count again and tells the lists once a page marked what it shows', async () => {
    const seen = { target: { type: 'REPORT', id: 'r1' }, through: occurredAt } as const;
    const marked = (updatedCount: number) => ({
      ok: true as const,
      data: { updatedCount, readAt: occurredAt },
    });
    const feed = followed();
    const told = vi.fn();
    feed.onSeen(told);
    await settle();
    readCount.mockClear();

    markTarget.mockResolvedValueOnce(marked(1));
    await expect(feed.markSeen(seen)).resolves.toBe(true);
    expect(markTarget).toHaveBeenCalledExactlyOnceWith(seen);
    expect(readCount).toHaveBeenCalledOnce();
    expect(told).toHaveBeenCalledOnce();
    await settle();

    // Nothing was unread there.
    markTarget.mockResolvedValueOnce(marked(0));
    await expect(feed.markSeen(seen)).resolves.toBe(true);
    markTarget.mockRejectedValueOnce(new TypeError('offline'));
    await expect(feed.markSeen(seen)).resolves.toBe(false);
    markTarget.mockResolvedValueOnce({ ok: false, status: 503 });
    await expect(feed.markSeen(seen)).resolves.toBe(false);
    expect(readCount).toHaveBeenCalledOnce();
    expect(told).toHaveBeenCalledOnce();
  });

  it('gives the connection back a minute after the tab is hidden and reads again on return', async () => {
    const feed = followed();
    const stale = vi.fn();
    feed.onStale(stale);
    showTab('hidden');
    await vi.advanceTimersByTimeAsync(HIDDEN_MS - 1);
    expect(connection.stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(connection.stop).toHaveBeenCalledOnce();

    showTab('visible');
    expect(connection.start).toHaveBeenCalledTimes(2);
    expect(stale).toHaveBeenCalledOnce();
  });

  it('keeps the connection of a tab shown again within the minute', async () => {
    followed();
    showTab('hidden');
    await vi.advanceTimersByTimeAsync(HIDDEN_MS / 2);
    showTab('visible');
    await vi.advanceTimersByTimeAsync(HIDDEN_MS);
    expect(connection.stop).not.toHaveBeenCalled();
  });

  it('leaves a hidden tab closed when the network is back, and gives back one that a hidden page opened', async () => {
    const feed = followed();
    showTab('hidden');
    await vi.advanceTimersByTimeAsync(HIDDEN_MS / 2);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(HIDDEN_MS / 2);
    expect(connection.stop).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event('online'));
    expect(connection.start).toHaveBeenCalledOnce();

    leaves.push(feed.follow());
    expect(connection.start).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(HIDDEN_MS);
    expect(connection.stop).toHaveBeenCalledTimes(2);
  });

  it('outlives a move to the next page and ends after the last one', async () => {
    readCount.mockResolvedValue(counted(2));
    const feed = createNotificationFeed();
    const leaveFirst = feed.follow();
    await settle();
    leaveFirst();
    await vi.advanceTimersByTimeAsync(LEAVE_MS - 1);
    const leaveSecond = feed.follow();
    await vi.advanceTimersByTimeAsync(LEAVE_MS);
    expect(connection.stop).not.toHaveBeenCalled();
    expect(feed.unreadCount()).toBe(2);

    leaveSecond();
    await vi.advanceTimersByTimeAsync(LEAVE_MS);
    expect(connection.stop).toHaveBeenCalledOnce();
    expect(feed.unreadCount()).toBeNull();
    connection.start.mockClear();
    showTab('visible');
    expect(connection.start).not.toHaveBeenCalled();
  });
});
