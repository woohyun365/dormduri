'use client';

import { ArrowLeft } from 'lucide-react';
import { goesBack } from '../model/backTarget';

// Back to the page the reader came from on this site, or home otherwise (model/backTarget.ts). The button
// uses the browser's history and location instead of the Next router, which keeps its chunk near 1KB (it was
// first made for the not-found screen, whose client parts ship with every page). Going home is a full load.
// `samePlacePaths` are addresses that count as this same place: the Legal screens pass both documents,
// so after switching between them or reopening one, going back leaves the Legal pages.
//
// It is an arrow before the title of a page with no page above it (Owner 2026-12-26): the caller puts it in a
// `relative` row with the h1 and centers it on the title's first line. From xl it stands in the margin left of the
// title, so the title keeps the column's edge.
export function BackButton({
  label,
  samePlacePaths,
  className = '',
}: {
  label: string;
  samePlacePaths?: readonly string[];
  /** Where the arrow sits against the title's first line. */
  className?: string;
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
      aria-label={label}
      className={`-ml-3 inline-flex size-11 shrink-0 items-center justify-center rounded-control hover:bg-brand-weak focus-visible:focus-ring xl:absolute xl:right-full xl:ml-0 xl:size-10 print:hidden ${className}`}
      onClick={onClick}
    >
      <ArrowLeft aria-hidden="true" className="size-5.5" />
    </button>
  );
}
