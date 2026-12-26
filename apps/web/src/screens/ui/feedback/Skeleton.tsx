import type { ReactNode } from 'react';

// The places of what a page still reads (Owner 2026-12-26). A box (a card, a list) that holds a value still being read is
// blank as a whole: its border and the lines between its rows stand from the start, and bars take the place of every word
// and mark in it, the names of its rows included, so words and bars never mix in one box. What stands outside such a box
// is drawn from the start. The bars and the spots turn visible after a short wait, so a quick read shows neither, and
// then glow together until the read ends. Screen readers hear LoadStatus instead. `data-skeleton` gives them that motion
// (styles/tokens/utilities.css) and is what hooks/skeletonRest.ts looks for.

/** A line still blank, as tall as a line of the text around it and as wide as a usual value. */
export function Bar({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" data-skeleton="" className={`skeleton-bar ${className}`} />;
}

/** The place of words the page knows, blank with the box around them: as wide as they are, over as many lines. */
export function WordsBar({ of }: { of: string }) {
  return <span aria-hidden="true" data-skeleton="" data-words={of} className="skeleton-words" />;
}

/** A round mark still blank (a row's icon, a person's first letter). */
export function Spot({ className }: { className: string }) {
  return (
    <span
      aria-hidden="true"
      data-skeleton=""
      className={`skeleton-spot shrink-0 rounded-full ${className}`}
    />
  );
}

/** A button's box with its words still blank. */
export function ButtonBar({ of }: { of: string }) {
  return (
    <div className="flex min-h-target-primary items-center justify-center rounded-control border border-stroke-subtle bg-layer-default text-body font-medium">
      <WordsBar of={of} />
    </div>
  );
}

/** The place of a part's name that only the read tells (the day over a group, which list comes first). */
export function HeadingBar() {
  return (
    <div className="text-title-3">
      <Bar className="w-20" />
    </div>
  );
}

/** A blank box, or several: drawn from the page's own boxes with bars and spots in them. */
export function Skeleton({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div aria-hidden="true" className={className}>
      {children}
    </div>
  );
}
