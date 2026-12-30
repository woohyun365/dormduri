'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useFocusPageTitle } from '../frame/pageTitle';
import type { LoadCopy } from '../model/loadCopy';
import { LOADING_QUIET_MS, type LoadState } from '../model/loadState';
import { LoadFailure } from './LoadFailure';

/** How long a read runs before a screen reader hears that it takes long. */
const SLOW_MS = 5_000;

/** A read's phase, `outdated`: it failed over a last value, `retrying`: that value is read again under the failure, or
 *  `missing`: it ended and there is nothing to show (a record that is gone). */
type Phase = LoadState<unknown>['status'] | 'outdated' | 'retrying' | 'missing';

type Words = {
  readonly loading: string;
  readonly slow: string;
  readonly done: string;
  /** Said at the end of a read that found nothing, unless what the page shows then says so itself. */
  readonly missing?: string;
  /** Said at the end of a read that failed, for a read beside the page's own: the page says its own failure itself. */
  readonly failed?: string;
};

// What a screen reader hears of a read that takes a while: that it runs, that it runs long, and then that it is done. A
// quick one is not told about, as nothing shows of it either. The line is on the page before its words come, which is what
// makes a live region speak. Nothing on the page says that a read runs long: its bars glow all the while (Owner 2026-12-26).
export function LoadAnnouncement({
  status,
  changing = false,
  words,
}: {
  status: Phase;
  changing?: boolean;
  words: Words;
}) {
  const waiting = changing || status === 'loading' || status === 'retrying';
  const [told, setTold] = useState<keyof Words | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const quiet = setTimeout(() => setTold('loading'), LOADING_QUIET_MS);
    const slow = setTimeout(() => setTold('slow'), SLOW_MS);
    return () => {
      clearTimeout(quiet);
      clearTimeout(slow);
    };
  }, [waiting]);
  if (!waiting && (told === 'loading' || told === 'slow'))
    setTold(
      status === 'ready'
        ? 'done'
        : status === 'missing'
          ? 'missing'
          : words.failed === undefined
            ? null
            : 'failed',
    );
  if (!waiting && told === null) return null;
  return (
    <p role="status" className="sr-only">
      {told ? words[told] : ''}
    </p>
  );
}

// A read of the page, before what it reads. While it runs its skeleton (`children`) keeps the place; a page that only
// lacks values has none and leaves bars where they go. A failure says so with the way to read again: the retry button goes
// away while the read runs, so the keyboard goes to the page's title. The failure is a picture in the middle, or a box over
// what stands without the read: a last value, or the rows' names of a page that says so (`rowsStand`). Under a last value it stays
// until the read succeeds: it dims when the read takes a while, its button takes no second press, and a read that fails
// again puts a new box there, which a screen reader says as the first. Keep it in its place when the read is done, with
// what was read after it: the screen reader's line that says so is spoken only from an element that was there while the
// read ran.
//
// A read beside the page's own (`side`: the list next to it, the record an appeal is about) is told about the same way,
// but the page goes on without it: its failure is the place's to show, without a way to read again.
export function LoadStatus({
  status,
  changing = false,
  copy,
  missing,
  silent = false,
  side = false,
  rowsStand = false,
  onRetry,
  children,
}: {
  status: Phase;
  changing?: boolean;
  copy: LoadCopy;
  /** What a screen reader hears when the read found nothing. */
  missing?: string;
  /** The page tells of this read itself, from a place that outlives this one. */
  silent?: boolean;
  side?: boolean;
  /** The page's own part keeps its rows or links while their values could not be read. */
  rowsStand?: boolean;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  const focusTitle = useFocusPageTitle();
  const retrying = status === 'retrying';
  const failed = status === 'unavailable' || status === 'outdated';
  const [last, setLast] = useState({ retrying, failures: 0, beside: status !== 'unavailable' });
  const beside = failed ? status === 'outdated' : last.beside;
  if (last.retrying !== retrying || last.beside !== beside)
    setLast({
      retrying,
      failures: last.failures + (last.retrying && failed ? 1 : 0),
      beside,
    });
  return (
    <>
      {silent ? null : (
        <LoadAnnouncement
          status={status}
          changing={changing}
          words={{
            loading: copy.loading.title,
            slow: copy.slow,
            done: copy.done,
            missing,
            failed: side ? copy.failed.title : undefined,
          }}
        />
      )}
      {(failed || retrying) && !side ? (
        <div key={last.failures} aria-busy={retrying} className={retrying ? 'dim-late' : ''}>
          <LoadFailure
            copy={copy.failed}
            beside={beside || rowsStand}
            onRetry={() => {
              if (retrying) return;
              focusTitle();
              onRetry?.();
            }}
          />
        </div>
      ) : status === 'loading' ? (
        children
      ) : null}
    </>
  );
}
