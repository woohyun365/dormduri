'use client';

import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

// Opens a talk at its last message, as a chat does (fe.state.talk-opens-last): once per talk, when its messages are first
// on the page, and never again while it is open. A message that comes later moves no one. When the last message is on the
// screen from the page's top, the page stays there. The page alone moves, not the focus, so a screen reader and the
// keyboard still start at the title.
export function useOpenAtLast(
  /** The talk on the page, or null while it is read. */
  talk: string | null,
  last: RefObject<HTMLElement | null>,
  /** Something at the page's top is to be read first. */
  topFirst = false,
) {
  // What stood at the top when the talk came onto the page decides. It may go while the talk is open, which moves no one.
  const [opened, setOpened] = useState({ talk, topFirst });
  if (opened.talk !== talk) setOpened({ talk, topFirst });
  const moved = opened.topFirst ? null : opened.talk;
  useLayoutEffect(() => showLast(moved, last.current), [moved, last]);
  // Next.js sets off for the top of a page it moves to after the layout effects of what it shows, which would undo the
  // first when the messages are there at once (fe.state.last-value-first).
  useEffect(() => showLast(moved, last.current), [moved, last]);
}

function showLast(talk: string | null, message: HTMLElement | null) {
  if (talk === null || !message) return;
  // Measured from the page's top, not from where it is now: that may be the place of the page before.
  if (message.getBoundingClientRect().bottom + window.scrollY <= window.innerHeight) return;
  // A smooth scroll under way (globals.css) goes on when the page is asked for the place it is still at, so it is ended
  // first. Nothing is drawn in between.
  window.scrollTo({ top: 0, behavior: 'instant' });
  // Its start at the screen's top, or as near as the page's end lets it: a long one is read from its start.
  message.scrollIntoView({ block: 'start', behavior: 'instant' });
}
