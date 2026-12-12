'use client';

import type { ReactNode } from 'react';
import { goesBack } from '../model/backTarget';
import { quietButton } from './buttons';

// Back to the page the reader came from on this site, or home otherwise (model/backTarget.ts). The button
// uses the browser's history and location instead of the Next router, which keeps its chunk near 1KB (it was
// first made for the not-found screen, whose client parts ship with every page). Going home is a full load.
// `samePlacePaths` are addresses that count as this same place: the Legal screens pass both documents,
// so after switching between them or reopening one, going back leaves the Legal pages.
export function BackButton({
  label,
  samePlacePaths,
  className,
  leading,
}: {
  label: string;
  samePlacePaths?: readonly string[];
  className?: string;
  /** A mark before the label (the account frame's arrow); the caller hides it from screen readers. */
  leading?: ReactNode;
}) {
  function onClick() {
    const [entry] = performance.getEntriesByType('navigation');
    // The Navigation API is missing in some browsers even though the DOM types declare it.
    const navigation = 'navigation' in window ? window.navigation : null;
    const current = navigation?.currentEntry ?? null;
    const before = current && current.index > 0 ? navigation?.entries()[current.index - 1] : null;
    const back = goesBack({
      sameSiteBefore: current ? current.index > 0 : null,
      entryBeforeUrl: before?.url ?? null,
      firstUrl: entry?.name ?? null,
      referrer: document.referrer,
      currentUrl: window.location.href,
      historyLength: window.history.length,
      samePlacePaths,
    });
    if (back) window.history.back();
    else window.location.assign(new URL('/', window.location.origin));
  }
  return (
    <button
      type="button"
      className={className ? `${quietButton} ${className}` : quietButton}
      onClick={onClick}
    >
      {leading}
      {label}
    </button>
  );
}
