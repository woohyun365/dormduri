'use client';

import type { ReceivedNotification } from '@repo/notifications-contract';
import { useRef, useState } from 'react';
import type { AccountRefusal } from '@/auth/api';
import type { InboxList } from '@/screens/notifications';
import { useSupportRead } from '@/support/hooks/useSupportRead';
import { notificationsApi } from '../api/notificationsApi';
import { rereadLimit, withArrival, withNextPage, withReread } from '../model/inboxPages';

const reads = {
  ALL: (signal: AbortSignal) => notificationsApi.list({ filter: 'ALL' }, signal),
  UNREAD: (signal: AbortSignal) => notificationsApi.list({ filter: 'UNREAD' }, signal),
} as const;

// One list of the inbox: its first page once `when` holds, the next pages, the notifications that arrive, and the top
// read again without leaving the page. A read again that fails keeps what the page shows.
export function useInboxList(
  filter: keyof typeof reads,
  { when, onRefused }: { when: boolean; onRefused: (refusal: AccountRefusal) => boolean },
) {
  const { state, retry, change } = useSupportRead(reads[filter], { when, onRefused });
  const [more, setMore] = useState<InboxList['more']>('idle');
  const asked = useRef(0);

  async function loadMore() {
    const cursor = state.status === 'ready' ? state.value.pageInfo.nextCursor : null;
    if (cursor === null) return;
    setMore('pending');
    const answer = await notificationsApi.list({ filter, cursor }).catch(() => null);
    if (answer?.ok) {
      change((read) => withNextPage(read, cursor, answer.data));
      setMore('idle');
    } else if (!answer || !onRefused(answer)) setMore('failed');
  }

  async function refresh() {
    if (state.status === 'unavailable') retry();
    if (state.status !== 'ready') return;
    const ask = (asked.current += 1);
    const answer = await notificationsApi
      .list({ filter, limit: rereadLimit(state.value) })
      .catch(() => null);
    if (ask !== asked.current || !answer) return;
    if (answer.ok) change((read) => withReread(read, answer.data));
    else onRefused(answer);
  }

  const add = (arrived: ReceivedNotification) => change((read) => withArrival(read, arrived));

  return { state, more, retry, loadMore, refresh, add };
}
