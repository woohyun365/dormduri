import type { ReactNode } from 'react';

// The quiet places of what a page still reads (Owner 2026-12-26): what the page already knows, its title, the names of
// its rows and its buttons, is drawn from the start, and only the values read from the service are left as faint bars.
// Both parts turn visible after a short wait, so a quick read shows neither, and nothing in them moves. They are hidden
// from screen readers, which hear LoadStatus instead. `data-skeleton` is what hooks/skeletonRest.ts looks for.

/** A value still being read, as tall as a line of the text around it. Give it the width of a usual value. */
export function Bar({ className }: { className: string }) {
  return <span aria-hidden="true" data-skeleton="" className={`skeleton-bar ${className}`} />;
}

/** The place of a part's name, where the name itself would move when the read is done (screens/README.md). */
export function HeadingBar() {
  return (
    <div className="text-title-3">
      <Bar className="w-20" />
    </div>
  );
}

/** A part of the page that is not there until it is read (a list's panel, a card), drawn from the page's own parts. */
export function Skeleton({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div aria-hidden="true" data-skeleton="" className={`skeleton ${className}`}>
      {children}
    </div>
  );
}
