'use client';

import { useEffect, useRef } from 'react';

const ENTRY_KEY = 'dormduriWindow';
let lastEntry = 0;

function currentEntry(): unknown {
  return (history.state as Record<string, unknown> | null)?.[ENTRY_KEY];
}

/**
 * Going back closes the opened window instead of leaving the page. While the component using it is mounted the page
 * holds one more history entry with the same address; going back to the entry before it calls `onDismiss`, and a
 * window closed another way takes its entry back.
 *
 * The entry is added on the next tick, so the effect React runs twice in development adds one. It copies
 * `history.state`: Next.js keeps its route tree there, and the signup's own leave guard its mark. Scroll
 * restoration is off for the entry under it, as that return must not move the page under the window.
 */
export function useBackDismiss(onDismiss: () => void) {
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  });

  useEffect(() => {
    let entry: string | null = null;
    const timer = setTimeout(() => {
      lastEntry += 1;
      entry = `${Date.now()}-${lastEntry}`;
      history.scrollRestoration = 'manual';
      history.pushState({ ...(history.state as object | null), [ENTRY_KEY]: entry }, '');
    });
    const onPopState = () => {
      if (entry === null || currentEntry() === entry) return;
      entry = null;
      dismiss.current();
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('popstate', onPopState);
      if (entry !== null && currentEntry() === entry) history.back();
    };
  }, []);
}
