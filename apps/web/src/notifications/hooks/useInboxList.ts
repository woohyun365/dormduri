'use client';

import type {
  ReceivedNotification,
  ReceivedNotificationListResponse,
} from '@repo/notifications-contract';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { AccountRefusal } from '@/auth/api';
import type { InboxList } from '@/screens/notifications';
import { usePageRead } from '@/hooks/usePageRead';
import { notificationsApi } from '../api/notificationsApi';
import {
  firstOf,
  needsReread,
  rereadLimit,
  withAllRead,
  withArrival,
  withNextPage,
  withoutRows,
  withRead,
  withReread,
} from '../model/inboxPages';

const reads = {
  ALL: (signal: AbortSignal) => notificationsApi.list({ filter: 'ALL' }, signal),
  UNREAD: (signal: AbortSignal) => notificationsApi.list({ filter: 'UNREAD' }, signal),
} as const;

// One list of the inbox: its first page once `when` holds, the next pages, the notifications that arrive, and the top
// read again without leaving the page. A read again that fails keeps what the page shows. What arrives while a read is
// on its way may not be in its answer: it goes on top of a read again, and the first page is read once more. The list the
// tab kept shows first; until this page's own read is answered it is treated like one still loading.
export function useInboxList(
  filter: keyof typeof reads,
  { when, onRefused }: { when: boolean; onRefused: (refusal: AccountRefusal) => boolean },
) {
  const {
    state,
    unchecked,
    retry: read,
    change,
    extend,
    latest,
  } = usePageRead(reads[filter], {
    keep: { name: `notifications:${filter}` },
    when,
    onRefused,
  });
  const [more, setMore] = useState<InboxList['more']>('idle');
  const asked = useRef(0);
  const arrivedSince = useRef<ReceivedNotification[]>([]);
  const missed = useRef(false);

  function retry() {
    setMore((at) => (at === 'failed' ? 'idle' : at));
    read();
  }

  async function loadMore() {
    setMore('pending');
    const own = await latest();
    if (!own) return setMore('failed');
    const cursor = own.pageInfo.nextCursor;
    if (cursor === null) return setMore('idle');
    const answer = await notificationsApi.list({ filter, cursor }).catch(() => null);
    if (answer?.ok) {
      extend((read) => withNextPage(read, cursor, answer.data));
      setMore('idle');
    } else if (!answer || !onRefused(answer)) setMore('failed');
  }

  async function refresh() {
    if (state.status === 'unavailable' || (state.status === 'ready' && state.failed))
      return retry();
    if (state.status !== 'ready' || unchecked) {
      missed.current = when;
      return;
    }
    const ask = (asked.current += 1);
    arrivedSince.current = [];
    const answer = await notificationsApi
      .list({ filter, limit: rereadLimit(state.value) })
      .catch(() => null);
    if (ask !== asked.current || !answer) return;
    const arrived = arrivedSince.current;
    if (answer.ok) {
      const withArrived = (read: ReceivedNotificationListResponse) =>
        arrived.reduce((list, one) => withArrival(list, one), read);
      const top = withArrived(answer.data);
      change(
        (read) => withArrived(withReread(read, answer.data)),
        (kept) => firstOf(kept, top),
      );
    } else onRefused(answer);
  }

  const readMissed = useEffectEvent(() => {
    if (!missed.current) return;
    missed.current = false;
    void refresh();
  });
  useEffect(() => {
    if (state.status === 'ready' && !unchecked) readMissed();
  }, [state.status, unchecked]);

  /** `pressed` holds the rows the member pressed, whose marks may still be on their way. */
  function add(arrived: ReceivedNotification, pressed: ReadonlySet<string>) {
    if (state.status !== 'ready') missed.current = when;
    else if (needsReread(state.value, arrived, pressed)) void refresh();
    arrivedSince.current.push(arrived);
    change((read) => withArrival(read, arrived, pressed));
  }

  const markRead = (id: string, readAt: string) => change((read) => withRead(read, id, readAt));
  const markAllRead = (readAt: string) => change((read) => withAllRead(read, readAt));

  const remove = (ids: readonly string[]) => change((read) => withoutRows(read, ids));

  return { state, more, retry, loadMore, refresh, add, markRead, markAllRead, remove };
}
