'use client';

import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { stepsUp } from '../model/stepsUp';

// A link to a page above this one. Going up adds no entry to the browser's history: when the page above is the one the
// reader came down from, the history goes back to it, and otherwise it takes this page's entry (#1528). A new tab, a
// copied address and the keyboard work as with any link, and a browser without the Navigation API always replaces.
export function UpLink({
  href,
  between,
  className,
  children,
}: {
  href: Route;
  /** The pages of the trail between that one and this page. */
  between?: readonly string[];
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      replace
      className={className}
      onNavigate={(event) => {
        // The DOM types declare the Navigation API even though some browsers do not have it.
        const navigation = 'navigation' in window ? window.navigation : null;
        const steps = stepsUp({
          entries: navigation?.entries().map((entry) => entry.url) ?? [],
          index: navigation?.currentEntry?.index ?? -1,
          target: href,
          between,
        });
        if (steps === null) return;
        event.preventDefault();
        window.history.go(-steps);
      }}
    >
      {children}
    </Link>
  );
}
