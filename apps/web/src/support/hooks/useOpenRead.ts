'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { AccountRefusal, AccountResult } from '@/auth/api';
import { forget, type Keep } from '@/auth/pageMemory';
import { usePageRead, type PageRead } from '@/hooks/usePageRead';
import { drawAroundBox } from '@/screens/ui/form/drawAroundBox';

// A page read (usePageRead) that is read again in its place while the page is open. What the page shows stays until the
// new answer, and for good when none comes; a record deleted meanwhile reads as missing. One read runs at a time and one
// more follows when something changed meanwhile, so many signals cost one read and an older answer never lands last. What
// the member sends goes first: a read that ran beside it may not know of it, so its answer is dropped and asked for again.
// The last value the tab kept is no answer yet: nothing is read beside the page's first read, and what comes in its place
// is not told as news.
export function useOpenRead<T>(
  read: (signal: AbortSignal) => Promise<AccountResult<T>>,
  {
    keep,
    when,
    onRefused,
    onReread,
    join,
  }: {
    keep: Keep<T>;
    when: boolean;
    onRefused?: (refusal: AccountRefusal) => boolean;
    /** What the page showed and what takes its place now. */
    onReread?: (before: T, now: T) => void;
    /** For a list that shows more than its first page (usePageRead). */
    join?: (shown: T, now: T) => T;
  },
) {
  const { state, unchecked, retry, change, extend, latest } = usePageRead(read, {
    keep,
    when,
    onRefused,
    join,
  });
  const [gone, setGone] = useState<AccountRefusal>();
  const shown = useRef<T>(undefined);
  const page = useRef<AbortController>(undefined);
  const due = useRef(false);
  const reading = useRef(false);
  const sending = useRef(0);
  const sendings = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    page.current = controller;
    return () => controller.abort();
  }, []);

  /** Draws what was read in place of what the page shows. */
  function show(now: T) {
    const before = shown.current;
    shown.current = now;
    drawAroundBox(() => {
      if (before !== undefined) onReread?.(before, now);
      change(
        (shown) => join?.(shown, now) ?? now,
        () => now,
      );
    });
  }

  async function refresh() {
    if (gone) return;
    if (state.status === 'unavailable') {
      if (state.refusal?.status !== 404) retry();
      return;
    }
    if (state.status === 'ready' && state.failed) return retry();
    due.current = true;
    const signal = page.current?.signal;
    if (!signal || reading.current) return;
    reading.current = true;
    while (due.current && shown.current !== undefined && sending.current === 0 && !signal.aborted) {
      due.current = false;
      const before = sendings.current;
      const answer = await read(signal).catch(() => null);
      if (signal.aborted) break;
      if (sendings.current !== before) due.current = true;
      else if (answer?.ok) show(answer.data);
      else if (answer && !onRefused?.(answer) && answer.status === 404) {
        forget(keep);
        setGone(answer);
      }
    }
    reading.current = false;
  }

  /** Runs a call that changes what is read; a read due meanwhile waits for it. */
  async function whileSending<Answer>(send: () => Promise<Answer>): Promise<Answer> {
    sending.current += 1;
    sendings.current += 1;
    try {
      return await send();
    } finally {
      sending.current -= 1;
      if (due.current) void refresh();
    }
  }

  const refreshDue = useEffectEvent(() => {
    if (due.current) void refresh();
  });
  useEffect(() => {
    const mine = state.status === 'ready' && !unchecked;
    shown.current = mine ? state.value : undefined;
    if (mine) refreshDue();
  }, [state, unchecked]);

  const now: PageRead<T> = gone ? { status: 'unavailable', refusal: gone } : state;
  return { state: now, unchecked, retry, change, extend, latest, show, refresh, whileSending };
}
