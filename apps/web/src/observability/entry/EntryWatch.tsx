'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { sendEntrySignal } from './entry-signal.client';
import { entryPageOf } from './entry-source';

/**
 * Tells the count of a visit on every page that opens without a login. It draws nothing. Moving to another page and
 * coming back from the browser's back-forward cache tell again: the signal itself holds a visit to once a day, so this
 * only counts a new day and sends a visit that did not get through.
 */
export function EntryWatch() {
  const pathname = usePathname();
  useEffect(() => {
    if (entryPageOf(pathname) === null) return undefined;
    sendEntrySignal('visited');
    const onPageShow = ({ persisted }: PageTransitionEvent) => {
      if (persisted) sendEntrySignal('visited');
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [pathname]);
  return null;
}
