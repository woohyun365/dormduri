'use client';

import { useLayoutEffect, useRef } from 'react';

// Where the keyboard goes when a list read twenty at a time gets the page the member asked for. Its more button goes away
// with the last page, so the first row after those that were there takes the focus; a last page without a new row leaves it
// on the row over the button. Nothing moves before that page is there, when it could not be read, or for another reason a
// list grows or shrinks: a page opened again shows its last rows first, and those read anew can have more on top. Rows are
// told by their elements and not by how many there were, since one can leave meanwhile, and by the whole row: what it holds
// changes when rows begin to be picked (Picking.tsx). It is settled with the drawing
// itself: an effect that ran after it would take a press made in between for one that is over.
export function useNextRowFocus(hasMore: boolean, more: 'idle' | 'pending' | 'failed') {
  const listRef = useRef<HTMLDivElement>(null);
  const before = useRef<ReadonlySet<Element | null> | null>(null);
  const rows = () => [
    ...(listRef.current?.querySelectorAll<HTMLElement>('li > a, li > button, li > label input') ??
      []),
  ];
  useLayoutEffect(() => {
    const seen = before.current;
    if (seen === null || more === 'pending') return;
    before.current = null;
    if (more === 'failed') return;
    const now = rows();
    const last = now.findLastIndex((row) => seen.has(row.closest('li')));
    (now[last + 1] ?? (hasMore ? undefined : now[last]))?.focus();
  }, [hasMore, more]);
  return {
    listRef,
    /** The member asks for the next page. */
    onAsk: () => {
      before.current = new Set(rows().map((row) => row.closest('li')));
    },
  };
}
