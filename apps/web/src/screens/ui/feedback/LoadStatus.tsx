'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { primaryButton } from '../controls/buttons';
import { Callout, FormMessage } from '../form';
import { useFocusPageTitle } from '../frame/pageTitle';
import type { LoadCopy } from '../model/loadCopy';
import { isReading, type LoadState } from '../model/loadState';

/** The wait before a read is told about: the delay of the `skeleton-bar` utility (styles/tokens/utilities.css). */
const QUIET_MS = 300;

/** A read's phase, or `missing`: it ended and there is nothing to show (a record that is gone). */
type Phase = LoadState<unknown>['status'] | 'missing';

/** Another value is read while the one before stays on the page, and since when: just now, or for long. */
export type Changing = false | 'loading' | 'slow';

type Words = {
  readonly loading: string;
  readonly done: string;
  /** Said at the end of a read that found nothing, unless what the page shows then says so itself. */
  readonly missing?: string;
  /** Said at the end of a read that failed, for a read beside the page's own: the page says its own failure itself. */
  readonly failed?: string;
};

// What a screen reader hears of a read that takes a while: that it runs, and then that it is done. A quick one is not
// told about, as nothing shows of it either. The line is on the page before its words come, which is what makes a live
// region speak.
export function LoadAnnouncement({
  status,
  changing = false,
  words,
}: {
  status: Phase;
  changing?: Changing;
  words: Words;
}) {
  const waiting = changing !== false || isReading(status);
  const [told, setTold] = useState<keyof Words | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setTold('loading'), QUIET_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  if (!waiting && told === 'loading')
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

// The places of what is read (its skeleton) while it runs. One that runs long says so in a box over them that takes no
// room, so nothing moves. A page with its own words for a failure draws this itself; the others have LoadStatus.
export function ReadPlaces({
  status,
  slow,
  children,
}: {
  status: 'loading' | 'slow';
  slow: { readonly title: string; readonly detail?: string };
  children: ReactNode;
}) {
  return (
    <div className="relative">
      {children}
      {status === 'slow' ? (
        <div className="absolute inset-x-0 top-0 z-10">
          <Callout tone="info" role="status" {...slow} />
        </div>
      ) : null}
    </div>
  );
}

// A read of the page, before what it reads. While it runs its skeleton (`children`) keeps the place; a page that only
// lacks values has none and leaves bars where they go. One that runs long says so over it. A failure says so with the way to read again: the retry button goes away while the read
// runs, so the keyboard goes to the page's title. Keep it in its place when the read is done, with what was read after
// it: the screen reader's line that says so is spoken only from an element that was there while the read ran.
//
// A read beside the page's own (`side`: the list next to it, the record an appeal is about) is told about the same way,
// but the page goes on without it: a slow one says so in one line, and its failure is the place's
// to show, without a way to read again.
export function LoadStatus({
  status,
  changing = false,
  copy,
  missing,
  silent = false,
  side = false,
  onRetry,
  children,
}: {
  status: Phase;
  changing?: Changing;
  copy: LoadCopy;
  /** What a screen reader hears when the read found nothing. */
  missing?: string;
  /** The page tells of this read itself, from a place that outlives this one. */
  silent?: boolean;
  side?: boolean;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  const focusTitle = useFocusPageTitle();
  return (
    <>
      {silent ? null : (
        <LoadAnnouncement
          status={status}
          changing={changing}
          words={{
            loading: copy.loading.title,
            done: copy.done,
            missing,
            failed: side ? copy.failed.title : undefined,
          }}
        />
      )}
      {status === 'unavailable' && !side ? (
        <div className="flex flex-col gap-4">
          <FormMessage detail={copy.failed.detail}>{copy.failed.title}</FormMessage>
          <div className="w-full sm:w-auto sm:self-start">
            <button
              type="button"
              onClick={() => {
                focusTitle();
                onRetry?.();
              }}
              className={`${primaryButton} px-6`}
            >
              {copy.failed.retry}
            </button>
          </div>
        </div>
      ) : isReading(status) && children ? (
        <ReadPlaces status={status} slow={side ? { title: copy.slow.title } : copy.slow}>
          {children}
        </ReadPlaces>
      ) : status === 'slow' || changing === 'slow' ? (
        <div className="fixed inset-x-gutter bottom-gutter z-10 mx-auto max-w-110">
          <Callout tone="info" role="status" {...copy.slow} />
        </div>
      ) : null}
    </>
  );
}
